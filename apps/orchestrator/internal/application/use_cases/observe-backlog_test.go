package usercases

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/LuoMuLoyal/lucent/orchestrator/internal/application/ports"
)

// fixedClock 让断言不依赖真实时间。
type fixedClock struct{ at time.Time }

func (c fixedClock) Now() time.Time { return c.at }

// stubReader 按队列名返回预设的计数或错误。
type stubReader struct {
	counts map[string]ports.QueueCounts
	errs   map[string]error
	calls  []string
}

func (r *stubReader) Counts(_ context.Context, queue string) (ports.QueueCounts, error) {
	r.calls = append(r.calls, queue)
	if err, ok := r.errs[queue]; ok {
		return ports.QueueCounts{}, err
	}
	c, ok := r.counts[queue]
	if !ok {
		return ports.QueueCounts{}, errors.New("no fixture for " + queue)
	}
	return c, nil
}

func newObserver(t *testing.T, reader ports.QueueLoadReader, queues []string) *BacklogObserver {
	t.Helper()
	o, err := NewBacklogObserver(reader, fixedClock{at: time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)}, queues)
	if err != nil {
		t.Fatalf("NewBacklogObserver: %v", err)
	}
	return o
}

func TestNewBacklogObserverRejectsMissingDependencies(t *testing.T) {
	if _, err := NewBacklogObserver(nil, fixedClock{}, []string{"q"}); err == nil {
		t.Fatal("expected an error for a nil reader")
	}
	if _, err := NewBacklogObserver(&stubReader{}, nil, []string{"q"}); err == nil {
		t.Fatal("expected an error for a nil clock")
	}
}

func TestNewBacklogObserverRejectsEmptyQueueList(t *testing.T) {
	// Observing zero queues would produce a permanently empty snapshot, which
	// reads like "everything is fine" instead of "misconfigured".
	if _, err := NewBacklogObserver(&stubReader{}, fixedClock{}, nil); err == nil {
		t.Fatal("expected an error for an empty queue list")
	}
}

func TestObserveReturnsLoadsInConfiguredOrder(t *testing.T) {
	reader := &stubReader{counts: map[string]ports.QueueCounts{
		"a": {Waiting: 1},
		"b": {Waiting: 2},
		"c": {Waiting: 3},
	}}
	o := newObserver(t, reader, []string{"c", "a", "b"})

	got := o.Observe(context.Background())

	if len(got.Failures) != 0 {
		t.Fatalf("unexpected failures: %v", got.Failures)
	}
	wantOrder := []string{"c", "a", "b"}
	if len(got.Loads) != len(wantOrder) {
		t.Fatalf("got %d loads, want %d", len(got.Loads), len(wantOrder))
	}
	for i, want := range wantOrder {
		if got.Loads[i].Queue != want {
			t.Fatalf("loads[%d].Queue = %q, want %q", i, got.Loads[i].Queue, want)
		}
	}
}

func TestObserveStampsEveryLoadWithTheSameObservationTime(t *testing.T) {
	reader := &stubReader{counts: map[string]ports.QueueCounts{
		"a": {Waiting: 1},
		"b": {Waiting: 2},
	}}
	o := newObserver(t, reader, []string{"a", "b"})

	got := o.Observe(context.Background())

	if len(got.Loads) != 2 {
		t.Fatalf("got %d loads, want 2", len(got.Loads))
	}
	if !got.Loads[0].ObservedAt.Equal(got.Loads[1].ObservedAt) {
		t.Fatalf("observation times differ: %v vs %v", got.Loads[0].ObservedAt, got.Loads[1].ObservedAt)
	}
	if got.Loads[0].ObservedAt.IsZero() {
		t.Fatal("observation time was not stamped")
	}
}

func TestObserveKeepsGoingWhenOneQueueFails(t *testing.T) {
	// The failure mode this guards against: one deleted queue makes the whole
	// snapshot empty, which hides the backlog of every other queue.
	boom := errors.New("boom")
	reader := &stubReader{
		counts: map[string]ports.QueueCounts{"b": {Waiting: 7}},
		errs:   map[string]error{"a": boom},
	}
	o := newObserver(t, reader, []string{"a", "b"})

	got := o.Observe(context.Background())

	if len(got.Loads) != 1 || got.Loads[0].Queue != "b" {
		t.Fatalf("expected only queue b to survive, got %+v", got.Loads)
	}
	if len(got.Failures) != 1 {
		t.Fatalf("expected one failure, got %v", got.Failures)
	}
	if !errors.Is(got.Failures["a"], boom) {
		t.Fatalf("expected queue a to carry the original error, got %v", got.Failures["a"])
	}
}

func TestObserveReportsEveryQueueWhenReaderIsDown(t *testing.T) {
	down := errors.New("redis down")
	reader := &stubReader{errs: map[string]error{"a": down, "b": down}}
	o := newObserver(t, reader, []string{"a", "b"})

	got := o.Observe(context.Background())

	// Observe never returns an error: a total outage shows up as "every queue
	// failed", so the caller's loop keeps running and records it as a metric.
	if len(got.Loads) != 0 {
		t.Fatalf("expected no loads, got %+v", got.Loads)
	}
	if len(got.Failures) != 2 {
		t.Fatalf("expected both queues to fail, got %v", got.Failures)
	}
}

func TestObserveReadsEachQueueExactlyOnce(t *testing.T) {
	reader := &stubReader{counts: map[string]ports.QueueCounts{
		"a": {}, "b": {},
	}}
	o := newObserver(t, reader, []string{"a", "b"})

	o.Observe(context.Background())

	if len(reader.calls) != 2 {
		t.Fatalf("expected 2 reads, got %d: %v", len(reader.calls), reader.calls)
	}
}

func TestQueuesReturnsACopy(t *testing.T) {
	o := newObserver(t, &stubReader{}, []string{"a", "b"})

	got := o.Queues()
	got[0] = "mutated"

	if o.Queues()[0] != "a" {
		t.Fatal("Queues() leaked its internal slice")
	}
}
