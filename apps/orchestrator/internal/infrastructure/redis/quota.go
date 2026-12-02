package redis

import (
	"context"
	"fmt"

	bullmq "github.com/taskforcesh/bullmq-go"
)

// SetQuotaConcurrency 实现 ports.QueueQuota。
//
// ## 它写的到底是什么
//
// BullMQ 把队列级并发上限存在 `bull:<queue>:meta` 的 `concurrency` 字段，
// 而 **`moveToActive` 的 Lua 脚本会检查它**。这条链路已在 2026-11-29 实测：
// 通过 Node 的 `setGlobalConcurrency` 写入后，一个 `concurrency: 8` 的 Node
// worker 峰值被压到 2；运行中从 8 收紧到 1 后，已有在途任务不被中断、
// 新任务不再取用。
//
// 所以 Go 只需写这一个值，Node worker 自己遵守，**执行路径一行不改**。
//
// ## 一个必须守住的语义反直觉点
//
// `bullmq-go` 的 `SetGlobalConcurrency(0)` 表示**移除限制**；
// 而 Node 的 `setGlobalConcurrency(0)` 会把 0 存进 meta，语义是
// **停止所有 worker**（队列永远 maxed）。两者相反。
//
// 领域层已拒绝 max < 1，这里再守一道：传 0 或负数时显式报错，而不是
// 悄悄退化成「移除限制」。一个本意是「暂停这条队列」的调用若导致
// 全速消费，是最危险的一种静默失败。
func (r *Reader) SetConcurrency(ctx context.Context, queue string, max int64) error {
	if queue == "" {
		return fmt.Errorf("queue name must not be empty")
	}
	if max < 1 {
		return fmt.Errorf(
			"refusing to set global concurrency %d for %q: 0 and below remove the limit in the Go port but stop every worker in Node",
			max, queue,
		)
	}

	q, err := r.open(ctx, queue)
	if err != nil {
		return err
	}
	defer q.Close()

	if err := q.SetGlobalConcurrency(ctx, max); err != nil {
		return fmt.Errorf("set global concurrency %d for %q: %w", max, queue, err)
	}
	return nil
}

// Concurrency 实现 ports.QueueQuota。
//
// nil 表示没有设置过上限（BullMQ 里就是 meta 没有 `concurrency` 字段）。
func (r *Reader) Concurrency(ctx context.Context, queue string) (*int64, error) {
	if queue == "" {
		return nil, fmt.Errorf("queue name must not be empty")
	}

	q, err := r.open(ctx, queue)
	if err != nil {
		return nil, err
	}
	defer q.Close()

	current, err := q.GlobalConcurrency(ctx)
	if err != nil {
		return nil, fmt.Errorf("read global concurrency for %q: %w", queue, err)
	}
	if current != nil && *current <= 0 {
		// Node 侧可以把 0 存进去（表示暂停）。这里把它归一成 nil 之外的原值，
		// 让上层能看出「有人把队列停了」，而不是当成"没限制"。
		zero := *current
		return &zero, nil
	}
	return current, nil
}

// open 打开一条队列的句柄。
//
// 与只读路径的区别：写配额需要**更新** meta，因此这里不能传
// `SkipMetasUpdate: true` —— 那会让 SetGlobalConcurrency 的写入被跳过
// （或至少行为不再只是"我没改它"）。写配额本来就是有副作用的操作。
func (r *Reader) open(_ context.Context, queue string) (*bullmq.Queue, error) {
	q, err := bullmq.NewQueue(queue, &bullmq.QueueOptions{
		Backend: r.backend,
	})
	if err != nil {
		return nil, fmt.Errorf("open queue %q: %w", queue, err)
	}
	return q, nil
}
