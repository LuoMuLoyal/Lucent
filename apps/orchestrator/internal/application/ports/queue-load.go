// Package ports 是编排器的出站端口集合。
//
// 应用层只认这些接口，不认 Redis、HTTP 或任何驱动。实现放在
// `internal/infrastructure/`，由 `cmd/orchestrator` 在装配处注入。
package ports

import (
	"context"
	"time"
)

// Clock 是时间源。
//
// 领域层刻意不调用 time.Now()：如果它自己取时间，测试就只能靠 sleep 或
// 真实时钟推进来断言「快照是什么时候采的」。注入一个 Clock，测试传固定
// 时刻即可，生产传 SystemClock{}。
type Clock interface {
	Now() time.Time
}

// QueueLoadReader 是**只读**的队列积压来源。
//
// ## 为什么这个端口只有读，没有写
//
// 它是 4.1「只读旁路」的边界。旁路阶段的编排器不 Add、不取 job、不建
// Worker、不写任何队列元数据 —— 一旦这个接口长出一个写方法，4.1 的验收
// 条件（「与现状行为一致，无副作用」）就失去了代码层面的保障。
// 写侧的端口会在 4.2 接管时单独引入（`JobDispatch`），不在这里扩展。
type QueueLoadReader interface {
	// Counts 返回一条队列各状态的 job 数。
	//
	// 各状态的含义与 BullMQ 一致：waiting（含 prioritized）、active、
	// delayed、failed。调用方负责把它装配成 `load.QueueLoad`。
	Counts(ctx context.Context, queue string) (QueueCounts, error)
}

// QueueCounts 是一条队列的原始计数。
//
// 刻意不复用 `bullmq.JobCounts`（`map[JobState]int64`）：那会把第三方
// 类型泄露进应用层，而应用层不该知道底层是哪套队列实现。
type QueueCounts struct {
	Waiting int64
	Active  int64
	Delayed int64
	Failed  int64
}
