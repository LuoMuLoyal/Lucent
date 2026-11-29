// Package usercases 是编排器的应用层用例。
//
// 应用层只编排「加载 → 行为 → 保存 → 发布事件」，不碰 IO 实现。
package usercases

import (
	"context"
	"fmt"

	"github.com/LuoMuLoyal/lucent/orchestrator/internal/application/ports"
	"github.com/LuoMuLoyal/lucent/orchestrator/internal/domain/load"
)

// BacklogObserver 是 4.1「只读旁路」的用例：采一份各队列的积压快照。
//
// ## 它的全部职责就是「读」
//
// 没有 enqueue、没有 dispatch、没有 worker。这个用例是相位 4.1 的验收对象
// 本身：只要它跑起来，编排器就在真实 Redis 上读到真实积压，而它对队列的
// 唯一影响是若干次只读命令。
//
// ## 单条队列读失败不拖垮整次采样
//
// 一条队列报错（被删、权限、瞬时超时）不该让另外 15 条的积压一起丢失 ——
// 那会让「某条队列没了」表现成「所有队列都没数据」。失败按队列记进
// Failed 列表，成功的照常返回。
type BacklogObserver struct {
	reader ports.QueueLoadReader
	clock  ports.Clock
	queues []string
}

// NewBacklogObserver 装配用例。
//
// queues 是**要观察的队列名**，与 Node 侧 `QUEUE_NAMES` 对齐。空列表是
// 配置错误而不是「什么都观察」：静默观察 0 条队列会产出永远为空的快照，
// 比直接报错更难发现。
func NewBacklogObserver(reader ports.QueueLoadReader, clock ports.Clock, queues []string) (*BacklogObserver, error) {
	if reader == nil {
		return nil, fmt.Errorf("queue load reader is required")
	}
	if clock == nil {
		return nil, fmt.Errorf("clock is required")
	}
	if len(queues) == 0 {
		return nil, fmt.Errorf("at least one queue must be observed")
	}
	return &BacklogObserver{reader: reader, clock: clock, queues: queues}, nil
}

// Observation 是一次采样结果。
type Observation struct {
	// Loads 是成功读到的队列，顺序与构造时的 queues 一致。
	Loads []load.QueueLoad
	// Failures 是读失败的队列，键为队列名。调用方据此告警，而不是把
	// 一条读不到的队列当成 0 积压。
	Failures map[string]error
}

// Observe 采一次快照。它**永不返回错误**：单条队列的失败已经按队列记录在
// Failures 里，整体失败（例如 Redis 全挂）表现为每一条都在 Failures 中。
//
// 这个选择是刻意的：调用方是一个定时循环，一次采样失败应该让循环继续并在
// 指标上体现，而不是让进程退出或让循环停摆。
func (o *BacklogObserver) Observe(ctx context.Context) Observation {
	observedAt := o.clock.Now()
	result := Observation{
		Loads:    make([]load.QueueLoad, 0, len(o.queues)),
		Failures: make(map[string]error, len(o.queues)),
	}

	for _, queue := range o.queues {
		counts, err := o.reader.Counts(ctx, queue)
		if err != nil {
			result.Failures[queue] = err
			continue
		}
		l, err := load.New(
			queue,
			counts.Waiting,
			counts.Active,
			counts.Delayed,
			counts.Failed,
			observedAt,
		)
		if err != nil {
			// 计数非法（负数是唯一可能）同样是这条队列的问题，不影响别人。
			result.Failures[queue] = err
			continue
		}
		result.Loads = append(result.Loads, l)
	}

	return result
}

// Queues 返回本用例观察的队列名，供调用方做标签/配置校验。
func (o *BacklogObserver) Queues() []string {
	out := make([]string, len(o.queues))
	copy(out, o.queues)
	return out
}
