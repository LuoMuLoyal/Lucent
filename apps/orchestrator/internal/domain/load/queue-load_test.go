package load

import (
	"testing"
	"time"
)

func at() time.Time { return time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC) }

func TestNewRejectsEmptyQueue(t *testing.T) {
	if _, err := New("", 0, 0, 0, 0, at()); err == nil {
		t.Fatal("expected an error for an empty queue name")
	}
}

func TestNewRejectsNegativeCounts(t *testing.T) {
	cases := []struct {
		name                             string
		waiting, active, delayed, failed int64
	}{
		{"waiting", -1, 0, 0, 0},
		{"active", 0, -1, 0, 0},
		{"delayed", 0, 0, -1, 0},
		{"failed", 0, 0, 0, -1},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if _, err := New("q", c.waiting, c.active, c.delayed, c.failed, at()); err == nil {
				t.Fatalf("expected an error for negative %s", c.name)
			}
		})
	}
}

func TestNewRejectsZeroObservationTime(t *testing.T) {
	if _, err := New("q", 1, 0, 0, 0, time.Time{}); err == nil {
		t.Fatal("expected an error for a zero observation time")
	}
}

func TestBacklogCountsWaitingAndDelayedOnly(t *testing.T) {
	// active is being worked on and failed is finished; folding them into the
	// backlog would make a healthy queue with historical failures look stuck.
	l, err := New("q", 3, 5, 2, 9, at())
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	if got, want := l.Backlog(), int64(5); got != want {
		t.Fatalf("Backlog() = %d, want %d", got, want)
	}
}

func TestIdleOnlyWhenEveryStateIsZero(t *testing.T) {
	idle, err := New("q", 0, 0, 0, 0, at())
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	if !idle.Idle() {
		t.Fatal("expected an all-zero load to be idle")
	}

	// A single failed job is not "idle": it is exactly the state worth surfacing.
	notIdle, err := New("q", 0, 0, 0, 1, at())
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	if notIdle.Idle() {
		t.Fatal("expected a load with a failed job not to be idle")
	}
}

func TestThresholdExceededOnEitherAxis(t *testing.T) {
	th, err := NewThreshold(10, 3)
	if err != nil {
		t.Fatalf("NewThreshold: %v", err)
	}

	cases := []struct {
		name            string
		waiting, active int64
		wantExceeded    bool
	}{
		{"below both", 9, 2, false},
		{"equal to both limits", 10, 3, false},
		{"waiting over", 11, 2, true},
		{"active over", 9, 4, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			l, err := New("q", c.waiting, c.active, 0, 0, at())
			if err != nil {
				t.Fatalf("New: %v", err)
			}
			if got := th.Exceeded(l); got != c.wantExceeded {
				t.Fatalf("Exceeded() = %v, want %v", got, c.wantExceeded)
			}
		})
	}
}

func TestNewThresholdRejectsNegativeLimits(t *testing.T) {
	if _, err := NewThreshold(-1, 0); err == nil {
		t.Fatal("expected an error for a negative waiting limit")
	}
	if _, err := NewThreshold(0, -1); err == nil {
		t.Fatal("expected an error for a negative active limit")
	}
}
