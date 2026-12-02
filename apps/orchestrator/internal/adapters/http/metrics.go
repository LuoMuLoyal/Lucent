package http

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// MetricsPath 是 Prometheus 抓取路径。
const MetricsPath = "/metrics"

// QueueLoadView 是 /metrics 需要的字段子集。
//
// 刻意不复用 `load.QueueLoad`：适配层输出的是**协议形状**（Prometheus 文本），
// 领域类型不该直接决定指标长什么样；将来加一个领域字段不应该自动多一条序列。
type QueueLoadView struct {
	Queue   string
	Waiting int64
	Active  int64
	Delayed int64
	Failed  int64
}

// Snapshot 是最近一次采样的结果，由采样循环写入、由 /metrics 读取。
//
// 用「最近一次快照」而不是「抓取时现读」：抓取频率与采样频率是两件事，
// 而且抓取不应该触发一次 Redis 往返（否则监控本身成了负载）。
type Snapshot struct {
	// ObservedAt 为零值表示还没采过样。
	ObservedAt time.Time
	// Loads 是各队列的积压。
	Loads []QueueLoadView
	// Failures 是读取失败的队列名 → 错误文本。
	Failures map[string]string
}

// MetricsHandler 渲染 Prometheus 文本格式。
//
// 指标名与 Node 侧保持同一命名族（`bullmq_*`），但**必须用不同的 job/service
// 标签**区分进程：接管期 Node 与 Go 会同时上报同一队列的积压，混在一起会
// 让看板无法解释是谁的数据。
//
// 用 `c.String` 而不是 `c.Data`：Prometheus 的 exposition 要能被 gzip 与
// 流式读到，字符串渲染是这里最直接的形式，也避免了跨 frame 的缓冲区。
func MetricsHandler(current func() Snapshot) gin.HandlerFunc {
	return func(c *gin.Context) {
		var b strings.Builder

		writeHeader(&b, "orchestrator_queue_waiting_jobs", "Jobs waiting in the queue.", "gauge")
		writeHeader(&b, "orchestrator_queue_active_jobs", "Jobs currently active in the queue.", "gauge")
		writeHeader(&b, "orchestrator_queue_delayed_jobs", "Jobs delayed in the queue.", "gauge")
		writeHeader(&b, "orchestrator_queue_failed_jobs", "Jobs failed in the queue.", "gauge")
		writeHeader(&b, "orchestrator_queue_load_failures", "Queues whose counts could not be read on the last sample.", "counter")
		writeHeader(&b, "orchestrator_last_sample_timestamp_seconds", "Unix time of the last successful queue sample.", "gauge")

		snap := current()

		// 固定排序，让同一份快照产出同一份文本（抓取 diff 才有意义）。
		views := append([]QueueLoadView(nil), snap.Loads...)
		sort.Slice(views, func(i, j int) bool { return views[i].Queue < views[j].Queue })

		for _, v := range views {
			writeSample(&b, "orchestrator_queue_waiting_jobs", v.Queue, v.Waiting)
			writeSample(&b, "orchestrator_queue_active_jobs", v.Queue, v.Active)
			writeSample(&b, "orchestrator_queue_delayed_jobs", v.Queue, v.Delayed)
			writeSample(&b, "orchestrator_queue_failed_jobs", v.Queue, v.Failed)
			writeSample(&b, "orchestrator_queue_load_failures", v.Queue, 0)
		}

		// 读失败的队列也要出现在序列里，且带着失败标记 —— 否则「队列读不到」
		// 会表现成「这条队列从指标里消失了」，看起来像是被删了。
		failedQueues := make([]string, 0, len(snap.Failures))
		for q := range snap.Failures {
			failedQueues = append(failedQueues, q)
		}
		sort.Strings(failedQueues)
		for _, q := range failedQueues {
			writeSample(&b, "orchestrator_queue_load_failures", q, 1)
		}

		if !snap.ObservedAt.IsZero() {
			fmt.Fprintf(&b, "orchestrator_last_sample_timestamp_seconds %d\n", snap.ObservedAt.Unix())
		} else {
			b.WriteString("orchestrator_last_sample_timestamp_seconds 0\n")
		}

		c.Data(http.StatusOK, "text/plain; version=0.0.4; charset=utf-8", []byte(b.String()))
	}
}

func writeHeader(b *strings.Builder, name, help, typ string) {
	fmt.Fprintf(b, "# HELP %s %s\n", name, help)
	fmt.Fprintf(b, "# TYPE %s %s\n", name, typ)
}

func writeSample(b *strings.Builder, name, queue string, value int64) {
	fmt.Fprintf(b, "%s{queue=%q} %d\n", name, queue, value)
}

// Holder 让采样循环与 HTTP 处理器共享最近一次快照，无需两边互相等待。
//
// 采样在写、抓取在读；用一把读写锁而不是 channel，因为抓取是稀疏的，
// 而每次采样都必须落地（丢掉一次采样就等于丢一段历史）。
type Holder struct {
	mu   sync.RWMutex
	snap Snapshot
}

// Store 覆盖最近一次快照。
func (h *Holder) Store(snap Snapshot) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.snap = snap
}

// Load 返回最近一次快照的副本。
func (h *Holder) Load() Snapshot {
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := Snapshot{
		ObservedAt: h.snap.ObservedAt,
		Loads:      append([]QueueLoadView(nil), h.snap.Loads...),
		Failures:   make(map[string]string, len(h.snap.Failures)),
	}
	for k, v := range h.snap.Failures {
		out.Failures[k] = v
	}
	return out
}

// NewRouter 装配运维端点的路由表。
//
// 路由集中在一处（而不是让每个 handler 自己认领路径），这样「编排器暴露了
// 哪些端点」永远只有一个地方可查 —— 增加业务端点时必须先过这里。
func NewRouter(current func() Snapshot) *gin.Engine {
	router := gin.New()
	// 用 gin.New 而不是 gin.Default：后者的 Logger 会把每次抓取的 /metrics
	// 请求打一条日志，而 Prometheus 的抓取是持续的，日志会被它淹没。
	// 恢复中间件保留 —— panic 不该让一个调度进程静默死掉。
	router.Use(gin.Recovery())

	router.GET(HealthPath, HealthHandler())
	router.GET(MetricsPath, MetricsHandler(current))

	return router
}
