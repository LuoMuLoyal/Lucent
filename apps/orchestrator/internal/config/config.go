// Package config 解析编排器的启动配置。
//
// 配置是基础设施关注点，刻意不进 domain/application：领域不该知道
// 「这些值是从环境变量来的」。
package config

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Env 键名。前缀 `ORCHESTRATOR_` 与 Node 侧的 `WORKER_*` 并列，一眼能看出
// 属于哪个进程。
const (
	// EnvEnabled 允许把编排器整个关掉而不改部署。默认 false：4.1 是只读
	// 旁路，但「默认不启动一个新增进程」仍是对生产最保守的选择。
	EnvEnabled = "ORCHESTRATOR_ENABLED"
	// EnvRedisAddr 形如 127.0.0.1:6379。刻意不收 URL：BullMQ 的 Redis
	// 连接是「地址 + 凭据 + DB + 前缀」四项，塞进一条 URL 会让密码里
	// 出现 `@` 或 `/` 时静默解析错。
	EnvRedisAddr = "ORCHESTRATOR_REDIS_ADDR"
	// EnvRedisUsername ACL 用户名（可选）。
	EnvRedisUsername = "ORCHESTRATOR_REDIS_USERNAME"
	// EnvRedisPassword 口令（requirepass 模式只填这一项）。
	EnvRedisPassword = "ORCHESTRATOR_REDIS_PASSWORD"
	// EnvRedisDB 逻辑库编号，默认 0。
	EnvRedisDB = "ORCHESTRATOR_REDIS_DB"
	// EnvRedisPrefix BullMQ key 前缀，默认 bull。**必须与 Node 侧一致**。
	EnvRedisPrefix = "ORCHESTRATOR_REDIS_PREFIX"
	// EnvQueues 逗号分隔的队列名，与 Node 侧 QUEUE_NAMES 对齐。
	EnvQueues = "ORCHESTRATOR_QUEUES"
	// EnvSampleIntervalMs 采样周期，默认 30000（与 Node 侧的
	// QUEUE_METRICS_POLL_INTERVAL_MS 相同，方便两边对照）。
	EnvSampleIntervalMs = "ORCHESTRATOR_SAMPLE_INTERVAL_MS"
	// EnvListenAddr 运维端点监听地址，默认 0.0.0.0:3100。
	EnvListenAddr = "ORCHESTRATOR_LISTEN_ADDR"
)

// MinSampleInterval 是采样周期的下限。
//
// 低于 1 秒的采样对「积压」这个量级没有意义（BullMQ 的消费延迟通常是
// 秒级），却会让 Redis 上多出一条持续的高频短查询。
const MinSampleInterval = time.Second

// DefaultQueues 是 4.1 默认观察的队列。
//
// 与 Node 侧 `QUEUE_NAMES` 对齐，但**只列 4.2 计划接管的候选**：只读旁路
// 观察全部 16 条当然也能跑，可一旦某条队列在 Node 侧被改名，编排器会
// 静默读到一条空队列。范围小一点，读不到时的差异更容易被发现。
var DefaultQueues = []string{
	"clinic-summary-pdf",
	"report-summary",
	"export",
	"medicine-recognition",
}

// Config 是解析并校验后的启动配置。
type Config struct {
	Enabled        bool
	RedisAddr      string
	RedisUsername  string
	RedisPassword  string
	RedisDB        int
	RedisPrefix    string
	Queues         []string
	SampleInterval time.Duration
	ListenAddr     string
}

// Loader 抽象「从哪儿读配置」，让测试不必碰 os.Getenv。
type Loader func(key string) (string, bool)

// FromEnv 返回基于 os.Getenv 的 Loader 形状。调用方传 os.LookupEnv。
func FromEnv(lookup func(string) (string, bool)) Loader {
	return func(key string) (string, bool) { return lookup(key) }
}

// Load 解析并校验。
//
// 校验是**严格**的：拼错的值、非法的数字、空的队列名都会让编排器起不来。
// 一个「静默用了默认值」的编排器会在接管阶段读写错队列，而它的症状是
// 「队列没人管」，不是报错。
func Load(loader Loader) (Config, error) {
	cfg := Config{
		RedisPrefix:    "bull",
		RedisDB:        0,
		SampleInterval: 30 * time.Second,
		ListenAddr:     "0.0.0.0:3100",
		Queues:         append([]string(nil), DefaultQueues...),
	}

	enabled, ok := loader(EnvEnabled)
	if !ok || strings.TrimSpace(enabled) == "" {
		// 未配置即关闭。启用必须显式写 true —— 与 Node 侧的
		// OPENAPI_EXPORT_SKIP_* 等开关同一处置。
		cfg.Enabled = false
	} else {
		switch strings.ToLower(strings.TrimSpace(enabled)) {
		case "true":
			cfg.Enabled = true
		case "false":
			cfg.Enabled = false
		default:
			return Config{}, fmt.Errorf("%s must be true or false, got %q", EnvEnabled, enabled)
		}
	}

	if v, ok := loader(EnvRedisAddr); ok && strings.TrimSpace(v) != "" {
		cfg.RedisAddr = strings.TrimSpace(v)
	}
	if v, ok := loader(EnvRedisUsername); ok {
		cfg.RedisUsername = strings.TrimSpace(v)
	}
	if v, ok := loader(EnvRedisPassword); ok {
		cfg.RedisPassword = v
	}
	if v, ok := loader(EnvRedisDB); ok && strings.TrimSpace(v) != "" {
		n, err := strconv.Atoi(strings.TrimSpace(v))
		if err != nil {
			return Config{}, fmt.Errorf("%s must be an integer, got %q", EnvRedisDB, v)
		}
		if n < 0 {
			return Config{}, fmt.Errorf("%s must not be negative, got %d", EnvRedisDB, n)
		}
		cfg.RedisDB = n
	}
	if v, ok := loader(EnvRedisPrefix); ok && strings.TrimSpace(v) != "" {
		cfg.RedisPrefix = strings.TrimSpace(v)
	}
	if v, ok := loader(EnvQueues); ok && strings.TrimSpace(v) != "" {
		queues, err := parseQueues(v)
		if err != nil {
			return Config{}, err
		}
		cfg.Queues = queues
	}
	if v, ok := loader(EnvSampleIntervalMs); ok && strings.TrimSpace(v) != "" {
		n, err := strconv.Atoi(strings.TrimSpace(v))
		if err != nil {
			return Config{}, fmt.Errorf("%s must be an integer (milliseconds), got %q", EnvSampleIntervalMs, v)
		}
		d := time.Duration(n) * time.Millisecond
		if d < MinSampleInterval {
			return Config{}, fmt.Errorf("%s must be at least %s, got %s", EnvSampleIntervalMs, MinSampleInterval, d)
		}
		cfg.SampleInterval = d
	}
	if v, ok := loader(EnvListenAddr); ok && strings.TrimSpace(v) != "" {
		cfg.ListenAddr = strings.TrimSpace(v)
	}

	if cfg.Enabled {
		// 启用时这些是硬条件。放在 Enabled 分支里而不是无条件校验：
		// 关闭状态下不该因为缺 Redis 地址而让整个进程起不来。
		if cfg.RedisAddr == "" {
			return Config{}, fmt.Errorf("%s is required when %s=true", EnvRedisAddr, EnvEnabled)
		}
		if len(cfg.Queues) == 0 {
			return Config{}, errors.New("at least one queue must be configured")
		}
	}

	return cfg, nil
}

// parseQueues 解析逗号分隔的队列名。
//
// 空项直接报错而不是跳过：`a,,b` 通常是手滑，静默跳过会让「我以为它
// 在观察 c」这种误解留到接管阶段。
func parseQueues(raw string) ([]string, error) {
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))
	for _, p := range parts {
		name := strings.TrimSpace(p)
		if name == "" {
			return nil, fmt.Errorf("%s contains an empty queue name: %q", EnvQueues, raw)
		}
		if _, dup := seen[name]; dup {
			// 重复项会让同一队列被采样两次，指标里出现重复序列。
			return nil, fmt.Errorf("%s contains a duplicate queue name: %q", EnvQueues, name)
		}
		seen[name] = struct{}{}
		out = append(out, name)
	}
	return out, nil
}
