package http

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

// gin 的 handler 需要 *gin.Context，测试用 gin.CreateTestContext 构造，
// 并且**走真实路由**而不是直接调用 handler：路由是否注册本身就是被验证的
// 一部分（路径写错时 handler 再对也白搭）。
func init() { gin.SetMode(gin.TestMode) }

func serve(router *gin.Engine, method, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(method, path, nil)
	router.ServeHTTP(rec, req)
	return rec
}

func emptySnapshot() Snapshot { return Snapshot{} }

func TestHealthReturnsOK(t *testing.T) {
	router := NewRouter(emptySnapshot)

	rec := serve(router, http.MethodGet, HealthPath)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"status":"ok"`) {
		t.Fatalf("body = %q", rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
}

func TestHealthRejectsNonGet(t *testing.T) {
	router := NewRouter(emptySnapshot)

	rec := serve(router, http.MethodPost, HealthPath)

	// gin 对未注册的方法返回 404（而不是 net/http 的 405）：路由是按
	// 「方法 + 路径」注册的，非 GET 根本没有这条路由。两者都是"不处理"，
	// 但断言要写实际行为，否则测试会假红。
	if rec.Code != http.StatusNotFound && rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d, want 404 or 405", rec.Code)
	}
}

func snapshotFixture() Snapshot {
	return Snapshot{
		ObservedAt: time.Unix(1795000000, 0).UTC(),
		Loads: []QueueLoadView{
			{Queue: "clinic-summary-pdf", Waiting: 3, Active: 1, Delayed: 0, Failed: 2},
			{Queue: "export", Waiting: 0, Active: 0, Delayed: 4, Failed: 0},
		},
		Failures: map[string]string{"report-summary": "connection refused"},
	}
}

func renderMetrics(snap Snapshot) string {
	router := NewRouter(func() Snapshot { return snap })
	rec := serve(router, http.MethodGet, MetricsPath)
	if rec.Code != http.StatusOK {
		panic("metrics returned " + http.StatusText(rec.Code))
	}
	return rec.Body.String()
}

func TestMetricsExposesQueueCounts(t *testing.T) {
	body := renderMetrics(snapshotFixture())

	for _, want := range []string{
		`orchestrator_queue_waiting_jobs{queue="clinic-summary-pdf"} 3`,
		`orchestrator_queue_active_jobs{queue="clinic-summary-pdf"} 1`,
		`orchestrator_queue_failed_jobs{queue="clinic-summary-pdf"} 2`,
		`orchestrator_queue_delayed_jobs{queue="export"} 4`,
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("missing %q in:\n%s", want, body)
		}
	}
}

func TestMetricsContentTypeIsPrometheusText(t *testing.T) {
	router := NewRouter(snapshotFixture)
	rec := serve(router, http.MethodGet, MetricsPath)

	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "text/plain") {
		t.Fatalf("Content-Type = %q, want a text/plain exposition", ct)
	}
}

func TestMetricsMarksFailedQueuesInsteadOfOmittingThem(t *testing.T) {
	// The failure mode this guards against: a queue that cannot be read simply
	// disappears from the exposition, which reads as "the queue was deleted"
	// rather than "we could not read it".
	body := renderMetrics(snapshotFixture())

	want := `orchestrator_queue_load_failures{queue="report-summary"} 1`
	if !strings.Contains(body, want) {
		t.Fatalf("missing failure marker %q in:\n%s", want, body)
	}
}

func TestMetricsReportsZeroFailureForHealthyQueues(t *testing.T) {
	body := renderMetrics(snapshotFixture())

	want := `orchestrator_queue_load_failures{queue="export"} 0`
	if !strings.Contains(body, want) {
		t.Fatalf("missing zero-failure series %q in:\n%s", want, body)
	}
}

func TestMetricsIsDeterministic(t *testing.T) {
	// Prometheus diffs and caches keyed on the exposition body; an unstable
	// ordering would make every scrape look like a change.
	first := renderMetrics(snapshotFixture())
	for i := 0; i < 5; i++ {
		if got := renderMetrics(snapshotFixture()); got != first {
			t.Fatalf("exposition changed between renderings:\n--- first ---\n%s\n--- now ---\n%s", first, got)
		}
	}
}

func TestMetricsReportsZeroTimestampBeforeFirstSample(t *testing.T) {
	body := renderMetrics(Snapshot{})

	if !strings.Contains(body, "orchestrator_last_sample_timestamp_seconds 0") {
		t.Fatalf("expected a zero timestamp, got:\n%s", body)
	}
}

func TestRouterDoesNotExposeUnknownPaths(t *testing.T) {
	// The orchestrator is a scheduler, not a web service: anything beyond the
	// two operational endpoints must 404.
	router := NewRouter(emptySnapshot)

	for _, path := range []string{"/", "/api/v1/health", "/admin", "/queues"} {
		rec := serve(router, http.MethodGet, path)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s returned %d, want 404", path, rec.Code)
		}
	}
}

func TestHolderRoundTripsAndIsolates(t *testing.T) {
	h := &Holder{}
	h.Store(snapshotFixture())

	got := h.Load()
	if len(got.Loads) != 2 {
		t.Fatalf("got %d loads, want 2", len(got.Loads))
	}

	// Mutating a returned snapshot must not corrupt the holder's state.
	got.Loads[0].Queue = "mutated"
	got.Failures["report-summary"] = "mutated"
	again := h.Load()
	if again.Loads[0].Queue == "mutated" {
		t.Fatal("Load() leaked the internal loads slice")
	}
	if again.Failures["report-summary"] == "mutated" {
		t.Fatal("Load() leaked the internal failures map")
	}
}
