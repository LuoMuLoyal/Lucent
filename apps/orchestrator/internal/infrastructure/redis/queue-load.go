// Package redis 是 QueueLoadReader 的 Redis 实现。
//
// 只依赖 `bullmq-go` 的 redisbackend；**不 import postgresbackend** ——
// 后者会把 pgx/v5 链进二进制，而编排器只连 Redis。
package redis

import (
	"context"
	"fmt"

	bullmq "github.com/taskforcesh/bullmq-go"
	"github.com/taskforcesh/bullmq-go/redisbackend"

	"github.com/LuoMuLoyal/lucent/orchestrator/internal/application/ports"
)

// Options 是连接与 key 布局的配置。
type Options struct {
	// Addr 形如 `127.0.0.1:6379`（不支持 URL，认证走 Username/Password）。
	Addr string
	// Username / Password 是 Redis 6 ACL 凭据；只填 Password 即传统的
	// requirepass 模式（本项目生产就是这种）。
	Username string
	Password string
	// DB 是逻辑库编号，BullMQ 默认用 0。
	DB int
	// Prefix 是 BullMQ 的 key 前缀，默认 `bull`。
	//
	// **必须与 Node 侧一致**：它决定了 `bull:<queue>:wait` 这类键落在哪。
	// 两边前缀不同时，编排器会读到一个「永远为空、也从不出错」的同名队列
	// ——这是最难发现的一类故障。
	Prefix string
}

// Reader 用 bullmq-go 读队列计数。
type Reader struct {
	backend bullmq.BackendFactory
}

// NewReader 建一个只读 reader。
func NewReader(opts Options) (*Reader, error) {
	if opts.Addr == "" {
		return nil, fmt.Errorf("redis address is required")
	}
	prefix := opts.Prefix
	if prefix == "" {
		prefix = "bull"
	}
	return &Reader{
		backend: redisbackend.New(redisbackend.Options{
			Addr:     opts.Addr,
			Username: opts.Username,
			Password: opts.Password,
			DB:       opts.DB,
			Prefix:   prefix,
		}),
	}, nil
}

// Counts 实现 ports.QueueLoadReader。
//
// `SkipMetasUpdate: true` 是这个方法在 4.1 里最重要的一行：它阻止读取动作
// 把队列元数据（version / maxLenEvents）写回 Redis。没有它，一个「只读」
// 进程也会改 Redis 状态，4.1 的「无副作用」验收就不再成立。
func (r *Reader) Counts(ctx context.Context, queue string) (ports.QueueCounts, error) {
	if queue == "" {
		return ports.QueueCounts{}, fmt.Errorf("queue name must not be empty")
	}

	q, err := bullmq.NewQueue(queue, &bullmq.QueueOptions{
		Backend:         r.backend,
		SkipMetasUpdate: true,
	})
	if err != nil {
		return ports.QueueCounts{}, fmt.Errorf("open queue %q: %w", queue, err)
	}
	defer q.Close()

	counts, err := q.JobCounts(
		ctx,
		bullmq.StateWaiting,
		bullmq.StateActive,
		bullmq.StateDelayed,
		bullmq.StateFailed,
	)
	if err != nil {
		return ports.QueueCounts{}, fmt.Errorf("read counts for %q: %w", queue, err)
	}

	// waiting 包含 prioritized：BullMQ 把带优先级的等待 job 记在同一个
	// wait 集合里，所以这里不再单独加 prioritized，否则会重复计数。
	return ports.QueueCounts{
		Waiting: counts[bullmq.StateWaiting] + counts[bullmq.StatePrioritized],
		Active:  counts[bullmq.StateActive],
		Delayed: counts[bullmq.StateDelayed],
		Failed:  counts[bullmq.StateFailed],
	}, nil
}
