// Package load 是「队列积压」这个聚合。
//
// 它是编排器的领域核心，**不 import 任何第三方包**：Redis、HTTP、指标都不
// 出现在这里，否则它就不再是领域。测试通过纯粹的构造即可覆盖，不需要
// 起 Redis。
package load

import (
	"fmt"
	"time"
)

// Threshold 定义「多少积压算异常」。它是值对象而不是裸数字，理由和
// auth 模块的 TTL 端口一样：调用方不该手里捏着一堆魔数比较。
type Threshold struct {
	waiting int64
	active  int64
}

// NewThreshold 建一个阈值。负值没有任何意义，直接拒绝而不是静默当成 0 ——
// 配错的值应该让编排器起不来，而不是让它永远不报警。
func NewThreshold(waiting, active int64) (Threshold, error) {
	if waiting < 0 || active < 0 {
		return Threshold{}, fmt.Errorf("threshold must not be negative: waiting=%d active=%d", waiting, active)
	}
	return Threshold{waiting: waiting, active: active}, nil
}

// Waiting 返回等待上限。
func (t Threshold) Waiting() int64 { return t.waiting }

// Active 返回在途上限。
func (t Threshold) Active() int64 { return t.active }

// Exceeded 判断这份积压是否越过阈值。任一项越线即算越线：waiting 高说明
// 消费不足，active 高说明卡住，两者都不该被另一项的「正常」掩盖。
func (t Threshold) Exceeded(l QueueLoad) bool {
	return l.Waiting > t.waiting || l.Active > t.active
}

// QueueLoad 是一条队列在某一刻的积压快照 —— 聚合根。
//
// 它只承载**已经观察到的数字**，不承载「怎么读出来」：读取是
// infrastructure 的事（`internal/infrastructure/redis`），这里只回答
// 「这份积压意味着什么」。
type QueueLoad struct {
	// Queue 是队列名，与 Node 侧 QUEUE_NAMES 对齐。
	Queue string
	// Waiting / Active / Delayed / Failed 是各状态的 job 数。
	Waiting int64
	Active  int64
	Delayed int64
	Failed  int64
	// ObservedAt 是这份快照的采样时刻。由调用方传入而不是这里取
	// time.Now()：领域层不碰时钟，否则测试只能靠 sleep。
	ObservedAt time.Time
}

// New 构造一份积压快照并校验不变量。
//
// 拒绝空队列名：一条无名队列的积压无法归属，留下去只会在指标里变成一条
// 标签为空的序列。
func New(queue string, waiting, active, delayed, failed int64, at time.Time) (QueueLoad, error) {
	if queue == "" {
		return QueueLoad{}, fmt.Errorf("queue name must not be empty")
	}
	if waiting < 0 || active < 0 || delayed < 0 || failed < 0 {
		return QueueLoad{}, fmt.Errorf(
			"counts must not be negative for queue %q: waiting=%d active=%d delayed=%d failed=%d",
			queue, waiting, active, delayed, failed,
		)
	}
	if at.IsZero() {
		return QueueLoad{}, fmt.Errorf("observation time must be set for queue %q", queue)
	}
	return QueueLoad{
		Queue:      queue,
		Waiting:    waiting,
		Active:     active,
		Delayed:    delayed,
		Failed:     failed,
		ObservedAt: at,
	}, nil
}

// Backlog 是「还没开始干的活」的总量。
//
// 只算 waiting + delayed：active 是正在干的，failed 是已经结束的，把它们
// 混进 backlog 会让一条正在正常消费、但有历史失败的队列看起来像积压。
func (l QueueLoad) Backlog() int64 { return l.Waiting + l.Delayed }

// Idle 表示这条队列当前没有任何值得报告的状态。
func (l QueueLoad) Idle() bool {
	return l.Waiting == 0 && l.Active == 0 && l.Delayed == 0 && l.Failed == 0
}
