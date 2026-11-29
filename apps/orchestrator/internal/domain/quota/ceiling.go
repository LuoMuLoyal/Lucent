package quota

import (
	"fmt"
	"sort"
)

// Ceiling 是 Node 侧的进程内并发上限，按队列给出。
//
// ## 为什么编排器必须知道它
//
// 并发是**两层叠加**的（2026-11-29 实测：队列级 6 + worker 级 3 → 实际 3）：
//
//   - 编排器写 `meta.concurrency` → 队列级上限，所有 worker 都看；
//   - Node 的 `QUEUE_*_CONCURRENCY` 热键 → 改 `worker.concurrency`，进程内属性。
//
// 实际并发取两者较小值。所以编排器**只能收紧、不能放宽**：Node 的进程内
// 并发永远是天棚。
//
// 不知道这一点的后果很具体：操作者把配额从 2 调到 8 期待提速，实际一点变化
// 都没有（Node worker 只有 3），然后去排查编排器「为什么没生效」——而编排器
// 完全正常。把它建模成领域概念，就能在决定配额时直接钳住，并在日志里说明
// 是被谁钳的。
type Ceiling map[string]int64

// CeilingFor 返回某队列的天棚。未登记表示「不知道」——调用方按无天棚处理，
// 但要意识到那意味着编排器可能设了一个永远达不到的值。
func (c Ceiling) CeilingFor(queue string) (int64, bool) {
	if c == nil {
		return 0, false
	}
	v, ok := c[queue]
	return v, ok
}

// Queues 返回已登记天棚的队列名，已排序。
func (c Ceiling) Queues() []string {
	out := make([]string, 0, len(c))
	for q := range c {
		out = append(out, q)
	}
	sort.Strings(out)
	return out
}

// Validate 拒绝非正的天棚值。
//
// 0 会让队列停摆（BullMQ 语义），负数无意义 —— 两者都该在启动期就拒绝，
// 而不是让编排器在运行时算出一个永远为 0 的目标。
func (c Ceiling) Validate() error {
	for queue, value := range c {
		if queue == "" {
			return fmt.Errorf("ceiling registered for an empty queue name")
		}
		if value < 1 {
			return fmt.Errorf("ceiling for %q must be at least 1, got %d", queue, value)
		}
	}
	return nil
}

// Clamp 把目标并发钳到天棚以下，并返回实际生效的值与被钳的事实。
//
// 第二个返回值表示是否发生了钳制 —— 调用方据此在日志里说明「目标 8 被
// Node 的 3 钳住」，而不是静默用一个不同的数。
func (c Ceiling) Clamp(queue string, target int64) (int64, bool) {
	ceiling, known := c.CeilingFor(queue)
	if !known || target <= ceiling {
		return target, false
	}
	return ceiling, true
}
