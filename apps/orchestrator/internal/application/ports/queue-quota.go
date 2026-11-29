package ports

import "context"

// QueueQuota 是**写**侧端口：把目标并发写进队列元数据。
//
// ## 为什么这个端口是「写」，而 4.1 的 QueueLoadReader 是「读」
//
// 4.1 的验收条件是「无副作用」，所以那个端口刻意只有读方法。4.2 的机制
// 恰好相反 —— 它**唯一**的副作用就是这一个写入，且写入的语义是 BullMQ 的
// 队列级并发上限：写进去之后所有 worker（含 Node 侧）自己遵守，执行路径
// 一行不改。
//
// 因此这个接口刻意只暴露一个方法。它不该长出「取任务」「Add」「建 Worker」
// ——那会把编排器变成执行者，而计划明确它只做调度。
type QueueQuota interface {
	// SetConcurrency 把队列的全局并发上限设为 max。
	//
	// max 必须 ≥ 1。0 在 BullMQ 语义里表示"始终 maxed"，会让队列停止被
	// 消费；领域层已拒绝该值，实现层仍要守住这条（bool 之外的第二道闸）。
	SetConcurrency(ctx context.Context, queue string, max int64) error

	// Concurrency 读回当前的全局并发上限。nil 表示没有设置。
	//
	// 用途是**幂等判断**：目标值与现有值一致时跳过写入，避免每一轮都改
	// 所有 worker 的取任务行为。
	Concurrency(ctx context.Context, queue string) (*int64, error)
}
