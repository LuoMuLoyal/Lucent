// Package quota 是「队列调度配额」这个聚合。
//
// 它回答一个问题：**这条队列此刻应该允许多少个任务同时在跑**。
// 编排器算出这个数并写进 BullMQ 的队列元数据，Node worker 自己遵守 ——
// 执行路径一行不改，这是 4.2 的全部机制。
//
// 零第三方依赖：Redis、时间、日志都不出现在这里。
package quota

import (
	"fmt"
	"sort"
	"time"
)

// Limit 是一条队列的并发上下限，值对象。
//
// 为什么需要两个数而不是一个：单档配额只能在「跑满」和「停」之间选。
// 我们要的是**积压高时尽快消化、积压清空时把 CPU 让给 api**，这是两个
// 不同目标，各需要一个边界。
type Limit struct {
	// Min 是空闲时允许的并发。必须 ≥ 1：0 会让队列永远不被消费
	// （BullMQ 把 0 当作"始终 maxed"），编辑器里手滑一次就是停摆。
	Min int64
	// Max 是积压越线时允许的并发。
	Max int64
}

// NewLimit 建一个上下限并校验。
func NewLimit(min, max int64) (Limit, error) {
	if min < 1 {
		return Limit{}, fmt.Errorf("min concurrency must be at least 1 (0 stops the queue entirely), got %d", min)
	}
	if max < min {
		return Limit{}, fmt.Errorf("max concurrency (%d) must not be below min (%d)", max, min)
	}
	return Limit{Min: min, Max: max}, nil
}

// Target 是某条队列的目标并发，附带算它的理由。
//
// 理由不是装饰：没有它，「刚才为什么并发是 1」只能靠猜。它会进日志与指标标签。
type Target struct {
	Queue       string
	Concurrency int64
	Reason      Reason
	// Changed 表示与上一次写入的目标不同。调用方据此跳过无意义的 Redis 写入
	// ——每次写入都会改变所有 worker 的下一轮取任务行为，不该白写。
	Changed bool
	// Clamped 表示目标值被 Node 侧的进程内并发钳住了。
	//
	// 这不是错误，但必须能被看见：操作者把配额调高却发现没提速时，
	// 「被谁钳的」是第一个要回答的问题。
	Clamped bool
	// WorkerCeiling 是生效的 Node 侧天棚（未登记时为 0）。
	WorkerCeiling int64
}

// Reason 是目标值的来源。
type Reason string

const (
	// ReasonIdle 积压已连续空闲足够久，降到下限。
	ReasonIdle Reason = "idle"
	// ReasonRaising 积压越线，提到上限。
	ReasonRaising Reason = "raising"
	// ReasonHolding 处于迟滞期，维持当前值。
	ReasonHolding Reason = "holding"
	// ReasonInitial 首次决定。没有历史时直接用上限：宁可一开始快点，
	// 也不要让一个刚接管的队列先爬坡。
	ReasonInitial Reason = "initial"
)

// Tuner 把「积压观察」翻译成「目标并发」。
//
// **有状态**：记住每条队列上次的目标与空闲起始时刻，用来实现迟滞。
// 没有迟滞时，积压恰好在阈值附近抖动会让并发每一轮都改一次，而每次写入
// 都改变所有 worker 的取任务行为 —— 那是拿调度抖动换一点点敏捷。
type Tuner struct {
	limits           map[string]Limit
	ceiling          Ceiling
	backlogThreshold int64
	idleFor          time.Duration
	last             map[string]state
}

// clamped 把目标值钳到 Node 的天棚以下，并把「被钳」的事实写进 Target。
func (t *Tuner) clamped(queue string, target int64, reason Reason) Target {
	value, wasClamped := t.ceiling.Clamp(queue, target)
	ceiling, hasCeiling := t.ceiling.CeilingFor(queue)
	out := Target{
		Queue:       queue,
		Concurrency: value,
		Reason:      reason,
		Clamped:     wasClamped,
	}
	if hasCeiling {
		out.WorkerCeiling = ceiling
	}
	return out
}

type state struct {
	concurrency int64
	// idleSince 是首次观察到「零积压」的时刻；零值表示当前不在空闲观察期。
	idleSince time.Time
}

// TunerOptions 是构造参数。
type TunerOptions struct {
	// Limits 是受调节的队列与其上下限。空 map 合法 —— 表示「没有队列要调节」，
	// 编排器什么都不写，部署它不改变任何行为。
	Limits map[string]Limit
	// Ceiling 是 Node 侧的进程内并发天花板（可选）。
	//
	// 编排器写的目标值会被钳到它以下，因为两层并发取较小值。不传即
	// 「不知道天花板」，此时按无天棚处理 —— 但调用方应意识到，对未登记
	// 天棚的队列，编排器可能设了一个永远达不到的值。
	Ceiling Ceiling
	// BacklogThreshold 是等待数超过多少算「需要提速」。
	BacklogThreshold int64
	// IdleFor 是零积压持续多久才降到 Min。
	//
	// 需要它的理由：积压清零的那一刻可能只是短暂排空（下一批马上到）。
	// 立刻降到 Min 会让下一批任务从头排队。
	IdleFor time.Duration
}

// NewTuner 建一个调节器。
func NewTuner(opts TunerOptions) (*Tuner, error) {
	if opts.BacklogThreshold < 0 {
		return nil, fmt.Errorf("backlog threshold must not be negative, got %d", opts.BacklogThreshold)
	}
	if opts.IdleFor < 0 {
		return nil, fmt.Errorf("idle grace must not be negative, got %s", opts.IdleFor)
	}
	if err := opts.Ceiling.Validate(); err != nil {
		return nil, fmt.Errorf("invalid worker ceiling: %w", err)
	}
	copied := make(map[string]Limit, len(opts.Limits))
	for queue, limit := range opts.Limits {
		if queue == "" {
			return nil, fmt.Errorf("limit configured for an empty queue name")
		}
		if _, err := NewLimit(limit.Min, limit.Max); err != nil {
			return nil, fmt.Errorf("queue %q: %w", queue, err)
		}
		copied[queue] = limit
	}
	return &Tuner{
		limits:           copied,
		ceiling:          opts.Ceiling,
		backlogThreshold: opts.BacklogThreshold,
		idleFor:          opts.IdleFor,
		last:             make(map[string]state, len(copied)),
	}, nil
}

// Queues 返回受调节的队列名，已排序（让白名单比对与日志输出稳定）。
func (t *Tuner) Queues() []string {
	out := make([]string, 0, len(t.limits))
	for q := range t.limits {
		out = append(out, q)
	}
	sort.Strings(out)
	return out
}

// Decide 为一条队列算出目标并发。未被配置的队列返回 `(Target{}, false)`。
//
// 这条边界是 4.2 的安全底线：白名单默认空，意味着一个队列都没配置时，
// 部署编排器不改变任何现有行为。
func (t *Tuner) Decide(queue string, waiting int64, now time.Time) (Target, bool) {
	limit, configured := t.limits[queue]
	if !configured {
		return Target{}, false
	}

	prev, seen := t.last[queue]
	if !seen {
		// 首次决定：从积压状态出发，越线用上限、未越线也用上限。
		// 「首次」不设 Min 起点 —— 刚接管的队列不该先爬坡。
		target := t.clamped(queue, limit.Max, ReasonInitial)
		next := state{concurrency: target.Concurrency}
		if waiting == 0 {
			next.idleSince = now
		}
		t.last[queue] = next
		target.Changed = true
		return target, true
	}

	// 积压越线：立刻提上限。这里不设宽限 —— 队列已经在排队了。
	if waiting > t.backlogThreshold {
		target := t.clamped(queue, limit.Max, ReasonRaising)
		t.last[queue] = state{concurrency: target.Concurrency}
		target.Changed = prev.concurrency != target.Concurrency
		return target, true
	}

	if waiting > 0 {
		// 有积压但未越线，或从越线回落：保持当前值并清掉空闲计时。
		// 这是迟滞的另一半 —— 回落过程中立刻降档会把一次批量入队切成几段排队。
		t.last[queue] = state{concurrency: prev.concurrency}
		return Target{
			Queue:       queue,
			Concurrency: prev.concurrency,
			Reason:      ReasonHolding,
			Changed:     false,
		}, true
	}

	// waiting == 0：进入空闲观察期。
	if prev.idleSince.IsZero() {
		t.last[queue] = state{concurrency: prev.concurrency, idleSince: now}
		return Target{
			Queue:       queue,
			Concurrency: prev.concurrency,
			Reason:      ReasonHolding,
			Changed:     false,
		}, true
	}
	if now.Sub(prev.idleSince) < t.idleFor {
		return Target{
			Queue:       queue,
			Concurrency: prev.concurrency,
			Reason:      ReasonHolding,
			Changed:     false,
		}, true
	}

	// 空闲期满：降到下限，并保留 idleSince（仍是空闲，不需要重新计时）。
	target := t.clamped(queue, limit.Min, ReasonIdle)
	t.last[queue] = state{concurrency: target.Concurrency, idleSince: prev.idleSince}
	target.Changed = prev.concurrency != target.Concurrency
	return target, true
}
