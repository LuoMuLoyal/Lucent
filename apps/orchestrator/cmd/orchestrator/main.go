// 编排器进程入口 —— 唯一的装配点。
//
// 它做三件事：读配置、把 infrastructure 的实现注入 application 的端口、
// 启动一个采样循环。**不含业务规则**；规则在 domain，编排在 use_cases。
//
// 当前阶段是 4.1「只读旁路」：只读队列计数并暴露指标，不 Add、不取 job、
// 不建 Worker、不写任何队列状态。接管（4.2）会在这里多装配一个 dispatcher，
// 而不是改动现有用例。
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	probe "github.com/LuoMuLoyal/lucent/orchestrator/internal/adapters/http"
	usercases "github.com/LuoMuLoyal/lucent/orchestrator/internal/application/use_cases"
	"github.com/LuoMuLoyal/lucent/orchestrator/internal/config"
	"github.com/LuoMuLoyal/lucent/orchestrator/internal/domain/quota"
	redisinfra "github.com/LuoMuLoyal/lucent/orchestrator/internal/infrastructure/redis"
)

// systemClock 是生产用的时间源。
type systemClock struct{}

func (systemClock) Now() time.Time { return time.Now() }

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelInfo,
	}))

	// gin 默认 debug 模式会打印整张路由表并警告切换模式；编排器的日志是
	// 结构化 JSON（与 Node 侧一致），gin 的彩色调试输出会污染采集。
	gin.SetMode(gin.ReleaseMode)

	cfg, err := config.Load(config.FromEnv(os.LookupEnv))
	if err != nil {
		// 配置错误直接退出：一个起得来的、但读错队列的编排器比一个起不来的
		// 更危险 —— 后者立刻可见，前者要到接管时才暴露。
		logger.Error("invalid configuration", "error", err)
		os.Exit(1)
	}

	if !cfg.Enabled {
		logger.Info("orchestrator disabled",
			"hint", "set "+config.EnvEnabled+"=true to start the read-only sidecar")
		return
	}

	reader, err := redisinfra.NewReader(redisinfra.Options{
		Addr:     cfg.RedisAddr,
		Username: cfg.RedisUsername,
		Password: cfg.RedisPassword,
		DB:       cfg.RedisDB,
		Prefix:   cfg.RedisPrefix,
	})
	if err != nil {
		logger.Error("cannot build the queue reader", "error", err)
		os.Exit(1)
	}

	observer, err := usercases.NewBacklogObserver(reader, systemClock{}, cfg.Queues)
	if err != nil {
		logger.Error("cannot build the backlog observer", "error", err)
		os.Exit(1)
	}

	holder := &probe.Holder{}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// 采样循环。第一次采样立刻跑一次，不等一个周期 —— 否则编排器刚起来
	// 的那 30 秒里 /metrics 会没有任何积压数据，看起来像"没队列"。
	go sampleLoop(ctx, logger, observer, holder, cfg.SampleInterval)

	// ── 4.2 配额调节（仅白名单队列）────────────────────────────
	// 白名单为空时这一段整个不装配：编排器退回 4.1 的纯只读形态，
	// 一个队列状态都不写。这是默认行为，也是部署 4.2 不改变现有行为的保证。
	if len(cfg.Quota.Queues) > 0 {
		limits := make(map[string]quota.Limit, len(cfg.Quota.Queues))
		for _, queue := range cfg.Quota.Queues {
			limits[queue] = quota.Limit{Min: cfg.Quota.Min, Max: cfg.Quota.Max}
		}
		tuner, err := quota.NewTuner(quota.TunerOptions{
			Limits:           limits,
			Ceiling:          quota.Ceiling(cfg.Quota.Ceilings),
			BacklogThreshold: cfg.Quota.BacklogThreshold,
			IdleFor:          cfg.Quota.IdleGrace,
		})
		if err != nil {
			logger.Error("cannot build the quota tuner", "error", err)
			os.Exit(1)
		}
		enforcer, err := usercases.NewQuotaEnforcer(reader, reader, systemClock{}, tuner)
		if err != nil {
			logger.Error("cannot build the quota enforcer", "error", err)
			os.Exit(1)
		}
		logger.Info("quota tuning enabled",
			"queues", cfg.Quota.Queues,
			"min", cfg.Quota.Min,
			"max", cfg.Quota.Max,
			"backlogThreshold", cfg.Quota.BacklogThreshold,
			"idleGrace", cfg.Quota.IdleGrace.String(),
		)
		go quotaLoop(ctx, logger, enforcer, holder, cfg.SampleInterval)
	} else {
		logger.Info("quota tuning disabled",
			"hint", "set "+config.EnvQuotaQueues+" to take over scheduling for specific queues")
	}

	if err := serveProbe(ctx, logger, holder, cfg.ListenAddr); err != nil {
		logger.Error("probe server failed", "error", err)
		os.Exit(1)
	}

	logger.Info("orchestrator stopped")
}

// sampleLoop 周期采样，永不退出除非 ctx 结束。
func sampleLoop(
	ctx context.Context,
	logger *slog.Logger,
	observer *usercases.BacklogObserver,
	holder *probe.Holder,
	interval time.Duration,
) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	sample := func() {
		obs := observer.Observe(ctx)
		holder.Store(toSnapshot(obs))
		if len(obs.Failures) > 0 {
			// 读失败不中断循环，但要留下痕迹：4.1 的意义就是让这些问题
			// 在接管生产队列之前暴露出来。
			for queue, err := range obs.Failures {
				logger.Warn("queue sample failed", "queue", queue, "error", err)
			}
		}
	}

	sample()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			sample()
		}
	}
}

// quotaLoop 周期调节配额，永不退出除非 ctx 结束。
//
// 与 sampleLoop 同周期：两者读的是同一份积压。合成一次采样既省一次
// Redis 往返，也让「指标里看到的积压」与「据它做出的配额决定」出自
// 同一个时刻 —— 分开采样时两者会差一个周期，排查时会让人怀疑数据。
func quotaLoop(
	ctx context.Context,
	logger *slog.Logger,
	enforcer *usercases.QuotaEnforcer,
	holder *probe.Holder,
	interval time.Duration,
) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	// 已被钳住的队列：避免每轮重复告警（采样是 30 秒一次，重复会淹没信号）。
	clampReported := make(map[string]struct{})

	apply := func() {
		for _, applied := range enforcer.Enforce(ctx) {
			if applied.Error != nil {
				logger.Warn("quota enforcement failed",
					"queue", applied.Queue, "error", applied.Error)
				continue
			}
			// 被 Node 侧进程内并发钳住时单独报：否则「调高配额却没提速」
			// 会被当成编排器故障，而它其实完全正常。
			//
			// 只在**状态变化**时报，不是每轮都报：采样是 30 秒一次，每轮一条
			// 告警会让这条本身重要的信号被自己的重复淹没。
			if applied.Target.Clamped {
				if _, reported := clampReported[applied.Queue]; !reported {
					clampReported[applied.Queue] = struct{}{}
					logger.Warn("quota target clamped by the Node worker ceiling",
						"queue", applied.Queue,
						"target", applied.Target.Concurrency,
						"workerCeiling", applied.Target.WorkerCeiling,
						"hint", "raise the queue's QUEUE_*_CONCURRENCY to go faster",
					)
				}
			} else {
				// 不再被钳：把记录清掉，将来再被钳时能重新报告一次。
				delete(clampReported, applied.Queue)
			}
			if !applied.Written {
				logger.Debug("quota unchanged",
					"queue", applied.Queue,
					"concurrency", applied.Target.Concurrency,
					"reason", string(applied.Target.Reason))
				continue
			}
			logger.Info("quota applied",
				"queue", applied.Queue,
				"concurrency", applied.Target.Concurrency,
				"reason", string(applied.Target.Reason))
		}
	}

	apply()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			apply()
		}
	}
}

// toSnapshot 把用例结果投影成适配层的只读形状。
//
// 适配层与领域类型刻意不共用结构：/metrics 的输出形状由监控协议决定，
// 不该被领域字段的增删牵着走。
func toSnapshot(obs usercases.Observation) probe.Snapshot {
	views := make([]probe.QueueLoadView, 0, len(obs.Loads))
	for _, l := range obs.Loads {
		views = append(views, probe.QueueLoadView{
			Queue:   l.Queue,
			Waiting: l.Waiting,
			Active:  l.Active,
			Delayed: l.Delayed,
			Failed:  l.Failed,
		})
	}
	failures := make(map[string]string, len(obs.Failures))
	for queue, err := range obs.Failures {
		failures[queue] = err.Error()
	}
	return probe.Snapshot{
		ObservedAt: time.Now(),
		Loads:      views,
		Failures:   failures,
	}
}

// serveProbe 起运维端点，阻塞到 ctx 结束。
func serveProbe(ctx context.Context, logger *slog.Logger, holder *probe.Holder, addr string) error {
	router := probe.NewRouter(holder.Load)

	server := &http.Server{
		Addr:              addr,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("probe listening", "addr", addr, "health", probe.HealthPath, "metrics", probe.MetricsPath)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			return fmt.Errorf("shutdown probe server: %w", err)
		}
		return nil
	}
}
