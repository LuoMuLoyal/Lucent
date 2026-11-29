package quota

import (
	"testing"
	"time"
)

func at(offset time.Duration) time.Time {
	return time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC).Add(offset)
}

func newTuner(t *testing.T, min, max int64, threshold int64, idleFor time.Duration) *Tuner {
	t.Helper()
	tuner, err := NewTuner(TunerOptions{
		Limits:           map[string]Limit{"q": {Min: min, Max: max}},
		BacklogThreshold: threshold,
		IdleFor:          idleFor,
	})
	if err != nil {
		t.Fatalf("NewTuner: %v", err)
	}
	return tuner
}

func TestNewLimitRejectsZeroMin(t *testing.T) {
	// Min=0 would mean "always maxed" in BullMQ terms: the queue stops being
	// consumed. That must never be constructible.
	if _, err := NewLimit(0, 4); err == nil {
		t.Fatal("expected an error for min=0")
	}
	if _, err := NewLimit(-1, 4); err == nil {
		t.Fatal("expected an error for a negative min")
	}
}

func TestNewLimitRejectsMaxBelowMin(t *testing.T) {
	if _, err := NewLimit(4, 2); err == nil {
		t.Fatal("expected an error when max < min")
	}
}

func TestNewTunerRejectsInvalidConfig(t *testing.T) {
	cases := map[string]TunerOptions{
		"negative threshold": {BacklogThreshold: -1},
		"negative idle":      {IdleFor: -1},
		"empty queue name":   {Limits: map[string]Limit{"": {Min: 1, Max: 2}}},
		"zero min":           {Limits: map[string]Limit{"q": {Min: 0, Max: 2}}},
		"max below min":      {Limits: map[string]Limit{"q": {Min: 5, Max: 2}}},
	}
	for name, opts := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := NewTuner(opts); err == nil {
				t.Fatalf("expected an error for %s", name)
			}
		})
	}
}

func TestUnconfiguredQueueIsLeftAlone(t *testing.T) {
	// The safety boundary for 4.2: with an empty whitelist the orchestrator
	// writes nothing, so deploying it cannot change existing behaviour.
	tuner := newTuner(t, 1, 8, 10, time.Minute)

	if _, ok := tuner.Decide("not-configured", 999, at(0)); ok {
		t.Fatal("expected an unconfigured queue to be ignored")
	}
}

func TestFirstDecisionRaisesImmediately(t *testing.T) {
	// A freshly adopted queue starts at the ceiling rather than climbing: there
	// is no ramp-up to justify starting at min.
	tuner := newTuner(t, 1, 8, 10, time.Minute)

	got, ok := tuner.Decide("q", 0, at(0))
	if !ok {
		t.Fatal("expected a decision")
	}
	if got.Concurrency != 8 {
		t.Fatalf("Concurrency = %d, want 8", got.Concurrency)
	}
	if got.Reason != ReasonInitial {
		t.Fatalf("Reason = %q, want %q", got.Reason, ReasonInitial)
	}
	if !got.Changed {
		t.Fatal("first decision should report Changed")
	}
}

func TestBacklogAboveThresholdRaises(t *testing.T) {
	tuner := newTuner(t, 1, 8, 10, time.Minute)
	tuner.Decide("q", 0, at(0)) // 初始化到上限

	// 先让它空闲降到下限
	for i := 0; i < 4; i++ {
		tuner.Decide("q", 0, at(time.Duration(i+1)*time.Minute))
	}
	low, _ := tuner.Decide("q", 0, at(10*time.Minute))
	if low.Concurrency != 1 {
		t.Fatalf("expected the idle floor, got %d", low.Concurrency)
	}

	got, _ := tuner.Decide("q", 11, at(11*time.Minute))
	if got.Concurrency != 8 {
		t.Fatalf("Concurrency = %d, want 8 after crossing the threshold", got.Concurrency)
	}
	if got.Reason != ReasonRaising {
		t.Fatalf("Reason = %q, want %q", got.Reason, ReasonRaising)
	}
	if !got.Changed {
		t.Fatal("raising from the floor should report Changed")
	}
}

func TestIdleFloorRequiresTheGracePeriod(t *testing.T) {
	tuner := newTuner(t, 1, 8, 10, 2*time.Minute)

	got, _ := tuner.Decide("q", 0, at(0))
	if got.Concurrency != 8 {
		t.Fatalf("Concurrency = %d, want 8 initially", got.Concurrency)
	}

	// 空闲计时从第一次观察到零积压开始。宽限之内不降。
	got, _ = tuner.Decide("q", 0, at(30*time.Second))
	if got.Concurrency != 8 {
		t.Fatalf("dropped to %d inside the grace period, want 8", got.Concurrency)
	}
	got, _ = tuner.Decide("q", 0, at(119*time.Second))
	if got.Concurrency != 8 {
		t.Fatalf("dropped to %d before the grace period elapsed, want 8", got.Concurrency)
	}

	// 期满：降到下限。
	got, _ = tuner.Decide("q", 0, at(121*time.Second))
	if got.Concurrency != 1 {
		t.Fatalf("Concurrency = %d, want 1 after the grace period", got.Concurrency)
	}
	if got.Reason != ReasonIdle {
		t.Fatalf("Reason = %q, want %q", got.Reason, ReasonIdle)
	}
}

func TestBacklogInsideGraceResetsTheIdleClock(t *testing.T) {
	// A batch arriving during the grace period must not be cut into segments by
	// a floor drop: the clock restarts instead.
	tuner := newTuner(t, 1, 8, 10, 2*time.Minute)

	tuner.Decide("q", 0, at(0))              // 空闲计时开始
	tuner.Decide("q", 5, at(90*time.Second)) // 有积压但未越线
	got, _ := tuner.Decide("q", 0, at(150*time.Second))

	if got.Concurrency != 8 {
		t.Fatalf("Concurrency = %d, want 8 (the clock should have restarted)", got.Concurrency)
	}
	if got.Reason != ReasonHolding {
		t.Fatalf("Reason = %q, want %q", got.Reason, ReasonHolding)
	}
}

func TestUnchangedDecisionsDoNotReportChanged(t *testing.T) {
	// Every write changes the fetch behaviour of all workers; writing the same
	// value again is pure overhead.
	tuner := newTuner(t, 1, 8, 10, time.Minute)
	tuner.Decide("q", 0, at(0))

	for i := 1; i <= 3; i++ {
		got, _ := tuner.Decide("q", 0, at(time.Duration(i)*10*time.Second))
		if got.Changed {
			t.Fatalf("decision %d reported Changed without a value change", i)
		}
	}
}

func TestHysteresisPreventsFlappingAroundTheThreshold(t *testing.T) {
	// Without hysteresis a backlog hovering at the threshold changes the
	// concurrency on every tick. This pins that it holds instead.
	tuner := newTuner(t, 1, 8, 10, time.Minute)
	tuner.Decide("q", 0, at(0))

	var changes int
	for i := 0; i < 6; i++ {
		waiting := int64(10)
		if i%2 == 0 {
			waiting = 11
		}
		got, _ := tuner.Decide("q", waiting, at(time.Duration(i)*time.Second))
		if got.Changed {
			changes++
		}
	}
	// 从上限出发、始终在阈值附近抖动 → 不该有任何一次变化。
	if changes != 0 {
		t.Fatalf("concurrency changed %d times while hovering at the threshold, want 0", changes)
	}
}

func TestQueuesIsSorted(t *testing.T) {
	tuner, err := NewTuner(TunerOptions{
		Limits: map[string]Limit{
			"zeta":  {Min: 1, Max: 2},
			"alpha": {Min: 1, Max: 2},
			"mu":    {Min: 1, Max: 2},
		},
	})
	if err != nil {
		t.Fatalf("NewTuner: %v", err)
	}

	got := tuner.Queues()
	want := []string{"alpha", "mu", "zeta"}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("Queues()[%d] = %q, want %q", i, got[i], want[i])
		}
	}
}
