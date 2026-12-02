package quota

import (
	"testing"
	"time"
)

func TestCeilingValidateRejectsInvalidValues(t *testing.T) {
	cases := map[string]Ceiling{
		"zero":     {"q": 0},
		"negative": {"q": -1},
		"empty":    {"": 3},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			if err := c.Validate(); err == nil {
				t.Fatalf("expected an error for %s", name)
			}
		})
	}
}

func TestCeilingValidateAcceptsHealthyValues(t *testing.T) {
	if err := (Ceiling{"q": 3, "r": 1}).Validate(); err != nil {
		t.Fatalf("Validate: %v", err)
	}
}

func TestClampLowersTargetToTheCeiling(t *testing.T) {
	c := Ceiling{"q": 3}

	got, clamped := c.Clamp("q", 8)
	if got != 3 {
		t.Fatalf("Clamp = %d, want 3", got)
	}
	if !clamped {
		t.Fatal("expected the clamp to be reported")
	}
}

func TestClampLeavesTargetsBelowTheCeiling(t *testing.T) {
	c := Ceiling{"q": 8}

	got, clamped := c.Clamp("q", 3)
	if got != 3 {
		t.Fatalf("Clamp = %d, want 3", got)
	}
	if clamped {
		t.Fatal("did not expect a clamp below the ceiling")
	}
}

func TestClampIsNoOpForUnknownQueues(t *testing.T) {
	// An unregistered ceiling means "we do not know", not "zero".
	c := Ceiling{"other": 2}

	got, clamped := c.Clamp("q", 8)
	if got != 8 {
		t.Fatalf("Clamp = %d, want 8 for an unknown queue", got)
	}
	if clamped {
		t.Fatal("did not expect a clamp for an unknown queue")
	}
}

func TestClampIsNoOpWithoutACeilingMap(t *testing.T) {
	var c Ceiling
	got, clamped := c.Clamp("q", 8)
	if got != 8 || clamped {
		t.Fatalf("Clamp = (%d, %v), want (8, false)", got, clamped)
	}
}

func TestTunerAppliesTheCeilingAndFlagsIt(t *testing.T) {
	// The failure this models: an operator raises the quota from 2 to 8 expecting
	// more throughput, but the Node worker only runs 3. Without this flag the
	// orchestrator looks broken while actually being correct.
	tuner, err := NewTuner(TunerOptions{
		Limits:           map[string]Limit{"q": {Min: 1, Max: 8}},
		Ceiling:          Ceiling{"q": 3},
		BacklogThreshold: 10,
		IdleFor:          time.Minute,
	})
	if err != nil {
		t.Fatalf("NewTuner: %v", err)
	}

	got, ok := tuner.Decide("q", 50, at(0))
	if !ok {
		t.Fatal("expected a decision")
	}
	if got.Concurrency != 3 {
		t.Fatalf("Concurrency = %d, want 3 (clamped to the worker ceiling)", got.Concurrency)
	}
	if !got.Clamped {
		t.Fatal("expected Clamped to be set so the operator can see why")
	}
	if got.WorkerCeiling != 3 {
		t.Fatalf("WorkerCeiling = %d, want 3", got.WorkerCeiling)
	}
}

func TestTunerWithoutACeilingUsesTheConfiguredMax(t *testing.T) {
	tuner, err := NewTuner(TunerOptions{
		Limits:           map[string]Limit{"q": {Min: 1, Max: 8}},
		BacklogThreshold: 10,
		IdleFor:          time.Minute,
	})
	if err != nil {
		t.Fatalf("NewTuner: %v", err)
	}

	got, _ := tuner.Decide("q", 50, at(0))
	if got.Concurrency != 8 {
		t.Fatalf("Concurrency = %d, want 8", got.Concurrency)
	}
	if got.Clamped {
		t.Fatal("did not expect a clamp without a ceiling")
	}
}

func TestTunerRejectsAnInvalidCeiling(t *testing.T) {
	_, err := NewTuner(TunerOptions{
		Limits:  map[string]Limit{"q": {Min: 1, Max: 4}},
		Ceiling: Ceiling{"q": 0},
	})
	if err == nil {
		t.Fatal("expected an error for a zero ceiling")
	}
}
