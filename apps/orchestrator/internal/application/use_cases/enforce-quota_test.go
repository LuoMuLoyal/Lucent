package usercases

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/LuoMuLoyal/lucent/orchestrator/internal/application/ports"
	"github.com/LuoMuLoyal/lucent/orchestrator/internal/domain/quota"
)

// 与 observe-backlog 共用的 stubReader / stubQuota 见各自文件的定义。
// fixedClock 在 observe-backlog_test.go 里定义，同包复用。

// stubQuota 记录写入，并可以模拟「读回」的既有值。
type stubQuota struct {
	current map[string]*int64
	writes  map[string][]int64
	listErr error
	setErr  map[string]error
}

func newStubQuota() *stubQuota {
	return &stubQuota{
		current: make(map[string]*int64),
		writes:  make(map[string][]int64),
		setErr:  make(map[string]error),
	}
}

func (s *stubQuota) SetConcurrency(_ context.Context, queue string, max int64) error {
	if err, ok := s.setErr[queue]; ok {
		return err
	}
	s.writes[queue] = append(s.writes[queue], max)
	v := max
	s.current[queue] = &v
	return nil
}

func (s *stubQuota) Concurrency(_ context.Context, queue string) (*int64, error) {
	if s.listErr != nil {
		return nil, s.listErr
	}
	return s.current[queue], nil
}

func buildEnforcer(t *testing.T, reader ports.QueueLoadReader, q ports.QueueQuota) *QuotaEnforcer {
	t.Helper()
	tuner, err := quota.NewTuner(quota.TunerOptions{
		Limits:           map[string]quota.Limit{"q": {Min: 1, Max: 8}},
		BacklogThreshold: 10,
		IdleFor:          time.Minute,
	})
	if err != nil {
		t.Fatalf("NewTuner: %v", err)
	}
	e, err := NewQuotaEnforcer(reader, q, fixedClock{at: time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)}, tuner)
	if err != nil {
		t.Fatalf("NewQuotaEnforcer: %v", err)
	}
	return e
}

func TestNewQuotaEnforcerRejectsMissingDependencies(t *testing.T) {
	tuner, _ := quota.NewTuner(quota.TunerOptions{})
	cases := map[string]struct {
		reader ports.QueueLoadReader
		quota  ports.QueueQuota
		tuner  *quota.Tuner
	}{
		"no reader": {nil, newStubQuota(), tuner},
		"no quota":  {&stubReader{}, nil, tuner},
		"no tuner":  {&stubReader{}, newStubQuota(), nil},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := NewQuotaEnforcer(c.reader, c.quota, fixedClock{}, c.tuner); err == nil {
				t.Fatalf("expected an error for %s", name)
			}
		})
	}
}

func TestEnforceWritesOnFirstDecision(t *testing.T) {
	reader := &stubReader{counts: map[string]ports.QueueCounts{"q": {Waiting: 0}}}
	q := newStubQuota()
	e := buildEnforcer(t, reader, q)

	got := e.Enforce(context.Background())

	if len(got) != 1 || got[0].Error != nil {
		t.Fatalf("unexpected result: %+v", got)
	}
	if !got[0].Written {
		t.Fatal("expected a write on the first decision")
	}
	if len(q.writes["q"]) != 1 || q.writes["q"][0] != 8 {
		t.Fatalf("writes = %v, want one write of 8", q.writes["q"])
	}
}

func TestEnforceSkipsWriteWhenValueUnchanged(t *testing.T) {
	// Every write changes the fetch behaviour of all workers; rewriting the same
	// value is pure scheduling jitter.
	reader := &stubReader{counts: map[string]ports.QueueCounts{"q": {Waiting: 0}}}
	q := newStubQuota()
	existing := int64(8)
	q.current["q"] = &existing
	e := buildEnforcer(t, reader, q)

	got := e.Enforce(context.Background())

	if got[0].Written {
		t.Fatal("expected no write when the target already matches")
	}
	if len(q.writes["q"]) != 0 {
		t.Fatalf("expected no writes, got %v", q.writes["q"])
	}
}

func TestEnforceKeepsGoingWhenOneQueueFails(t *testing.T) {
	boom := errors.New("redis down")
	reader := &stubReader{
		counts: map[string]ports.QueueCounts{"b": {Waiting: 0}},
		errs:   map[string]error{"a": boom},
	}
	tuner, err := quota.NewTuner(quota.TunerOptions{
		Limits: map[string]quota.Limit{
			"a": {Min: 1, Max: 4},
			"b": {Min: 1, Max: 4},
		},
		BacklogThreshold: 10,
		IdleFor:          time.Minute,
	})
	if err != nil {
		t.Fatalf("NewTuner: %v", err)
	}
	q := newStubQuota()
	e, err := NewQuotaEnforcer(reader, q, fixedClock{at: time.Now()}, tuner)
	if err != nil {
		t.Fatalf("NewQuotaEnforcer: %v", err)
	}

	got := e.Enforce(context.Background())

	if len(got) != 2 {
		t.Fatalf("got %d results, want 2", len(got))
	}
	if got[0].Error == nil || !errors.Is(got[0].Error, boom) {
		t.Fatalf("expected queue a to carry the read error, got %v", got[0].Error)
	}
	if got[1].Error != nil {
		t.Fatalf("queue b should have succeeded, got %v", got[1].Error)
	}
	if !got[1].Written {
		t.Fatal("queue b should have been written despite queue a failing")
	}
}

func TestEnforceReportsWriteFailures(t *testing.T) {
	reader := &stubReader{counts: map[string]ports.QueueCounts{"q": {Waiting: 0}}}
	q := newStubQuota()
	q.setErr["q"] = errors.New("write rejected")
	e := buildEnforcer(t, reader, q)

	got := e.Enforce(context.Background())

	if got[0].Error == nil {
		t.Fatal("expected the write failure to be reported")
	}
	if got[0].Written {
		t.Fatal("a failed write must not be reported as written")
	}
}

func TestEnforceReportsReadFailureOfCurrentQuota(t *testing.T) {
	reader := &stubReader{counts: map[string]ports.QueueCounts{"q": {Waiting: 0}}}
	q := newStubQuota()
	q.listErr = errors.New("cannot read meta")
	e := buildEnforcer(t, reader, q)

	got := e.Enforce(context.Background())

	if got[0].Error == nil {
		t.Fatal("expected the read failure to be reported")
	}
	if len(q.writes["q"]) != 0 {
		t.Fatal("must not write when the current value is unknown")
	}
}
