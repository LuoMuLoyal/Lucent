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
	// EnvQuotaQueues 是要调节配额的队列白名单，逗号分隔。
	//
	// **默认空**。这是 4.2 的安全底线：一个队列都没列入时，编排器只做
	// 4.1 的只读观察，不写任何队列状态 —— 部署它不改变现有行为。
	EnvQuotaQueues = "ORCHESTRATOR_QUOTA_QUEUES"
	// EnvQuotaMin / EnvQuotaMax 是白名单队列的并发上下限，默认 1 / 4。
	EnvQuotaMin = "ORCHESTRATOR_QUOTA_MIN"
	EnvQuotaMax = "ORCHESTRATOR_QUOTA_MAX"
	// EnvQuotaBacklogThreshold 等待数超过多少算需要提速，默认 20。
	EnvQuotaBacklogThreshold = "ORCHESTRATOR_QUOTA_BACKLOG_THRESHOLD"
	// EnvQuotaIdleGraceMs 零积压持续多久才降到下限，默认 120000（2 分钟）。
	EnvQuotaIdleGraceMs = "ORCHESTRATOR_QUOTA_IDLE_GRACE_MS"
	// EnvQuotaCeilings 是 Node 侧进程内并发天花板，形如
	// `clinic-summary-pdf=3,export=2`，逗号分隔。
	//
	// 并发是**两层叠加**的：编排器写队列级上限，Node 的 QUEUE_*_CONCURRENCY
	// 改 worker 进程内并发，实际取较小值。不提供天花棚时编排器可能设一个
	// 永远达不到的值（写 8 但 Node 只有 3），然后被误认为"没生效"。
	EnvQuotaCeilings = "ORCHESTRATOR_QUOTA_CEILINGS"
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
	// Quota 是 4.2 的配额调节配置。Quota.Queues 为空即"不接管任何队列"。
	Quota QuotaConfig
}

// QuotaConfig 是配额调节的配置。
//
// 与只读观察（`Config.Queues`）分开：两者是不同的权限面。观察全部队列是
// 安全的，**改配额**只允许白名单里的队列 —— 混成一个列表会让「加一条观察
// 队列」意外变成「接管这条队列」。
type QuotaConfig struct {
	// Queues 白名单。空表示不调节任何队列。
	Queues []string
	// Min / Max 并发上下限。
	Min int64
	Max int64
	// BacklogThreshold 等待数超过它即提到 Max。
	BacklogThreshold int64
	// IdleGrace 零积压持续多久才降到 Min。
	IdleGrace time.Duration
	// Ceilings 是 Node 侧的进程内并发天花板（队列名 → 并发数）。
	//
	// 编排器把目标值钳到它以下。未列出的队列按"不知道天花板"处理。
	Ceilings map[string]int64
}

// 默认值：Min=1（不能是 0，那会停掉队列）、Max=4、阈值 20、宽限 2 分钟。
const (
	DefaultQuotaMin              int64 = 1
	DefaultQuotaMax              int64 = 4
	DefaultQuotaBacklogThreshold int64 = 20
	DefaultQuotaIdleGrace              = 2 * time.Minute
)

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
		Quota: QuotaConfig{
			// 白名单默认空 —— 4.2 的安全底线。
			Min:              DefaultQuotaMin,
			Max:              DefaultQuotaMax,
			BacklogThreshold: DefaultQuotaBacklogThreshold,
			IdleGrace:        DefaultQuotaIdleGrace,
		},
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

	// ── 4.2 配额调节 ────────────────────────────────────────────
	// 白名单默认空；只有显式列出队列才会写队列状态。
	if v, ok := loader(EnvQuotaQueues); ok && strings.TrimSpace(v) != "" {
		queues, err := parseQueues(v)
		if err != nil {
			return Config{}, fmt.Errorf("%s: %w", EnvQuotaQueues, err)
		}
		cfg.Quota.Queues = queues
	}
	if v, ok := loader(EnvQuotaMin); ok && strings.TrimSpace(v) != "" {
		n, err := parseInt64(EnvQuotaMin, v)
		if err != nil {
			return Config{}, err
		}
		cfg.Quota.Min = n
	}
	if v, ok := loader(EnvQuotaMax); ok && strings.TrimSpace(v) != "" {
		n, err := parseInt64(EnvQuotaMax, v)
		if err != nil {
			return Config{}, err
		}
		cfg.Quota.Max = n
	}
	if v, ok := loader(EnvQuotaBacklogThreshold); ok && strings.TrimSpace(v) != "" {
		n, err := parseInt64(EnvQuotaBacklogThreshold, v)
		if err != nil {
			return Config{}, err
		}
		cfg.Quota.BacklogThreshold = n
	}
	if v, ok := loader(EnvQuotaIdleGraceMs); ok && strings.TrimSpace(v) != "" {
		n, err := parseInt64(EnvQuotaIdleGraceMs, v)
		if err != nil {
			return Config{}, err
		}
		cfg.Quota.IdleGrace = time.Duration(n) * time.Millisecond
	}
	if v, ok := loader(EnvQuotaCeilings); ok && strings.TrimSpace(v) != "" {
		ceilings, err := parseCeilings(v)
		if err != nil {
			return Config{}, err
		}
		cfg.Quota.Ceilings = ceilings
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

	// 配额上下限在任何情况下都要校验：Min=0 会让队列停摆，Max<Min 则永远
	// 提不到上限。这类错误不该等到第一次写 Redis 才发作。
	if err := validateQuota(cfg.Quota); err != nil {
		return Config{}, err
	}
	if err := assertQuotaQueuesAreObserved(cfg.Queues, cfg.Quota.Queues); err != nil {
		return Config{}, err
	}

	return cfg, nil
}

// parseCeilings 解析 `queue=n,queue=n` 形式的 Node 侧并发天花板。
//
// 格式错误一律拒绝：把 `clinic-summary-pdf=3` 写成 `clinic-summary-pdf:3`
// 会让编排器以为「没有天花板」，然后设一个 Node 根本达不到的配额 —— 症状是
// 「调高了却没提速」，而不会有任何报错。
func parseCeilings(raw string) (map[string]int64, error) {
	out := make(map[string]int64)
	for _, pair := range strings.Split(raw, ",") {
		pair = strings.TrimSpace(pair)
		if pair == "" {
			return nil, fmt.Errorf("%s contains an empty entry: %q", EnvQuotaCeilings, raw)
		}
		eq := strings.IndexByte(pair, '=')
		if eq <= 0 || eq == len(pair)-1 {
			return nil, fmt.Errorf(
				"%s entry %q must be <queue>=<concurrency>", EnvQuotaCeilings, pair,
			)
		}
		queue := strings.TrimSpace(pair[:eq])
		if _, dup := out[queue]; dup {
			return nil, fmt.Errorf("%s lists %q twice", EnvQuotaCeilings, queue)
		}
		n, err := parseInt64(EnvQuotaCeilings, strings.TrimSpace(pair[eq+1:]))
		if err != nil {
			return nil, fmt.Errorf("%s entry %q: %w", EnvQuotaCeilings, pair, err)
		}
		if n < 1 {
			return nil, fmt.Errorf(
				"%s entry %q must be at least 1 (%d would make the worker take no jobs)",
				EnvQuotaCeilings, pair, n,
			)
		}
		out[queue] = n
	}
	return out, nil
}

// validateQuota 校验配额上下限与宽限。
func validateQuota(q QuotaConfig) error {
	if q.Min < 1 {
		return fmt.Errorf("%s must be at least 1 (0 stops the queue entirely), got %d", EnvQuotaMin, q.Min)
	}
	if q.Max < q.Min {
		return fmt.Errorf("%s (%d) must not be below %s (%d)", EnvQuotaMax, q.Max, EnvQuotaMin, q.Min)
	}
	if q.BacklogThreshold < 0 {
		return fmt.Errorf("%s must not be negative, got %d", EnvQuotaBacklogThreshold, q.BacklogThreshold)
	}
	if q.IdleGrace < 0 {
		return fmt.Errorf("%s must not be negative, got %s", EnvQuotaIdleGraceMs, q.IdleGrace)
	}
	return nil
}

// assertQuotaQueuesAreObserved 要求配额白名单里的队列同时也在观察列表里。
//
// 只调不读会让调节器拿不到积压：它只能按初始值写一次上限，然后再也不变，
// 看起来「在调节」其实什么都没做。这种半配置必须在启动期拦住。
func assertQuotaQueuesAreObserved(observed, quotaQueues []string) error {
	if len(quotaQueues) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(observed))
	for _, q := range observed {
		seen[q] = struct{}{}
	}
	for _, q := range quotaQueues {
		if _, ok := seen[q]; !ok {
			return fmt.Errorf(
				"%s lists %q but it is not in %s; a quota-managed queue must also be observed, otherwise the tuner never sees its backlog",
				EnvQuotaQueues, q, EnvQueues,
			)
		}
	}
	return nil
}

// parseInt64 解析一个整数环境变量，错误信息带上键名。
func parseInt64(key, raw string) (int64, error) {
	n, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%s must be an integer, got %q", key, raw)
	}
	return n, nil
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
