package usercases

import (
	"context"
	"fmt"
	"time"

	"github.com/LuoMuLoyal/lucent/orchestrator/internal/application/ports"
	"github.com/LuoMuLoyal/lucent/orchestrator/internal/domain/quota"
)

// QuotaEnforcer 是 4.2 的用例：把观察到的积压翻译成调度配额并施加。
//
// ## 它做什么、不做什么
//
// 做：读积压 → 问领域「目标并发是多少」→ 需要时写队列元数据。
// 不做：取任务、执行任务、改任何业务逻辑。Node worker 仍然自己从队列取活，
// 只是它取多少个由这里写的数字决定。
//
// 这就是计划 §2.2 倾向的「少一跳、少一个失败面」形态：编排器不参与执行，
// 只调配额。执行路径一行不改。
type QuotaEnforcer struct {
	reader ports.QueueLoadReader
	quota  ports.QueueQuota
	clock  ports.Clock
	tuner  *quota.Tuner
}

// NewQuotaEnforcer 装配用例。
func NewQuotaEnforcer(
	reader ports.QueueLoadReader,
	quotaPort ports.QueueQuota,
	clock ports.Clock,
	tuner *quota.Tuner,
) (*QuotaEnforcer, error) {
	if reader == nil {
		return nil, fmt.Errorf("queue load reader is required")
	}
	if quotaPort == nil {
		return nil, fmt.Errorf("queue quota port is required")
	}
	if clock == nil {
		return nil, fmt.Errorf("clock is required")
	}
	if tuner == nil {
		return nil, fmt.Errorf("quota tuner is required")
	}
	return &QuotaEnforcer{reader: reader, quota: quotaPort, clock: clock, tuner: tuner}, nil
}

// Applied 是一条队列本轮的处理结果。
type Applied struct {
	Queue string
	// Target 是领域给出的目标（含理由）。
	Target quota.Target
	// Written 表示真正写了队列元数据。目标与现有值相同时为 false。
	Written bool
	// Error 非空表示这一条失败，不影响其他队列。
	Error error
}

// Enforce 对配置里的每条队列补一次配额。
//
// 与 `Observe` 同一取舍：**永不返回错误**。单条队列失败记进该条结果，
// 其余照常处理 —— 一条队列写不进去不该让别人也停在错的配额上。
func (e *QuotaEnforcer) Enforce(ctx context.Context) []Applied {
	now := e.clock.Now()
	queues := e.tuner.Queues()
	results := make([]Applied, 0, len(queues))

	for _, queue := range queues {
		target, written, err := e.enforceOne(ctx, queue, now)
		results = append(results, Applied{
			Queue:   queue,
			Target:  target,
			Written: written,
			Error:   err,
		})
	}
	return results
}

// enforceOne 处理一条队列：读积压 → 决定目标 → 必要时写入。
// 第二个返回值表示是否真的写了 Redis。
func (e *QuotaEnforcer) enforceOne(ctx context.Context, queue string, now time.Time) (quota.Target, bool, error) {
	var target quota.Target

	counts, err := e.reader.Counts(ctx, queue)
	if err != nil {
		return target, false, fmt.Errorf("read backlog for %q: %w", queue, err)
	}

	decided, ok := e.tuner.Decide(queue, counts.Waiting, now)
	if !ok {
		// 竞态兜底：tuner.Queues() 与 Decide 的配置应当一致。真不一致时
		// 不静默跳过，明说这条队列没被处理。
		return target, false, fmt.Errorf("queue %q is not configured in the tuner", queue)
	}
	target = decided

	current, err := e.quota.Concurrency(ctx, queue)
	if err != nil {
		return target, false, fmt.Errorf("read current quota for %q: %w", queue, err)
	}

	// 值相同就不写。每次写入都会改变所有 worker 的下一轮取任务行为，
	// 白写一遍是纯粹的调度抖动。
	if current != nil && *current == target.Concurrency {
		target.Changed = false
		return target, false, nil
	}

	if err := e.quota.SetConcurrency(ctx, queue, target.Concurrency); err != nil {
		return target, false, fmt.Errorf("set quota %d for %q: %w", target.Concurrency, queue, err)
	}
	target.Changed = true
	return target, true, nil
}
