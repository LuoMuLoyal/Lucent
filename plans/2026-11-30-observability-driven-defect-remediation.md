# 可观测性反查：日志 / 链路 / 指标暴露的代码层缺陷与修复计划

> 结论日期：2026-11-30
> 取证对象：阿里云 `47.94.95.42` 监控栈（VictoriaMetrics `8428` / VictoriaLogs `9428` / VictoriaTraces `10428` / Grafana `3001`），
> 被观测服务：华为云 `122.9.146.162:3000`（Lucent monolith，arm64，Node v26.13.0，`/root/lucent-run/apps/monolith/dist/main.js`）
> 数据窗口：日志 **2026-10-31T00:00:12Z → 2026-11-30T01:25:09Z**（最新日志比实时晚约 9.3 h，属日志管线延迟/停滞，见 D7）；指标为当前瞬时值
> 进程：`process_start_time_seconds` = **2026-11-28T05:42Z**，采样时已运行 45.1 h

---

## 0. 先分清"演练"与"稳态"，否则会误判严重度

四个端口**均可直连**，未使用 `Lumos` 下的服务器凭证。所有异常**高度集中在一个时间点**：

| 时间窗（UTC）              | 日志条数                  | 说明                                                                    |
| -------------------------- | ------------------------- | ----------------------------------------------------------------------- |
| 10-31 → 11-27（28 天合计） | ~23,300                   | 正常业务期，日均不足 900 条                                             |
| **11-28 02:00–09:00**      | **~67,900（占全量 74%）** | **压测 / 故障演练日**（`ops/stress-test/results/2026-11-28/REPORT.md`） |
| 11-29 → 11-30              | ~200                      | 恢复稳态                                                                |

**稳态体检（采样时刻）**：近 6 h 总请求 `increase(http_requests_total[6h])` = **14**；429 = **0**；error = **0**；慢查询 = **0**；BullMQ 各队列 waiting/active 全 **0**；RSS 418 MB / heap used 202 MB；事件循环 p99 **10.3 ms**；GC minor 0.13 ms/s。

> 因此本计划列出的**不是线上正在发生的故障**，而是三类东西：
> ① 演练**暴露出来的真实代码缺陷**（不改就会复发）；
> ② **观测体系自身的缺陷**（这才是最大收获——它让①在发生时看不见）；
> ③ **契约 / 工具链漂移**（与业务无关但会误导排查）。

> **本轮复核又撤回了 D11 一条**（扇出写放大）：去抖早已实现且生产去重率 98%，
> 详见其小节。保留撤回记录是为了不让后人用同样的推理再走一遍。

---

## 1. 缺陷总账（按修复优先级）

| #       | 缺陷                                                                                  | 性质                          | 严重度  | 关键证据                                                                                                |
| ------- | ------------------------------------------------------------------------------------- | ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| **D1**  | **健康检查端点未 `@SkipThrottle()`，探针被自己限流**                                  | 代码缺陷                      | 🔴 高   | `429 GET /api/v1/health` **27,806** 次（11-28 单小时）                                                  |
| **D2**  | **限流存储无运行时降级：Redis 抖动 → 全站 500**                                       | 代码缺陷                      | 🔴 高   | 构造期 try/catch 对 ioredis 惰性连接**是死分支**                                                        |
| **D3**  | **Outbox 在 DB 事务内做 Redis 入队，且轮询无重入保护**                                | 代码缺陷（违反自身 ADR 注释） | 🔴 高   | 247 次 `Outbox poll cycle failed` + 294 次 `Unable to start a transaction`                              |
| **D4**  | **"慢查询"日志记录的是事件循环排队，不是 DB 耗时**                                    | 代码缺陷（误导性观测）        | 🟠 中高 | 10,714 条，avg **28.9 s**、max **138 s**，而均为 PK/索引等值查询                                        |
| **D5**  | **`/metrics` 与 `/api/v1/health*` 被同时踢出指标与链路**                              | 观测缺陷                      | 🟠 中高 | `shouldSkip` + 1,000 条 trace 里只有 20 个 HTTP span，全为 `/metrics` 与扫描器                          |
| **D6**  | **BullMQ 轮询自动埋点制造 trace 噪声，业务请求 trace 近乎为零**                       | 观测缺陷                      | 🟠 中高 | 3,594 span 中 `moveStalledJobsToWait` **388**、`evalsha` **417**；业务 HTTP span **0**                  |
| **D7**  | **VictoriaLogs 落盘是 at-most-once：超时即丢批次，无重试无计数**                      | 代码缺陷                      | 🟠 中   | 151 次 `VictoriaLogs ingest failed`；`flush()` 先清空 buffer 再发                                       |
| **D8**  | **`records` 列表 ORDER BY 含 `createdAt`，索引不覆盖 → 窗口内排序**                   | 性能缺陷（潜在）              | 🟡 中   | 慢查询首条 SQL：`ORDER BY occurred_at ASC, created_at ASC`，索引仅 `[userId, occurredAt, occurredTime]` |
| **D9**  | **`openapi.json` 残留不存在的 `GET /api/v1/health`（`getHealth`）**                   | 契约漂移                      | 🟡 中   | 契约有该 operation，`src/` 内无该 operationId                                                           |
| **D10** | **搜索端点 `.strict()` + 参数名 `q/pageSize`，自家运维脚本用 `query/limit` 恒定 400** | 契约 / 工具链漂移             | 🟡 中   | 7,557 × 400；占全部被度量请求的 **67%**（11,296 中的 7,557）                                            |
| **D11** | ~~单条 domain event 扇出 3 个队列，写放大~~ **前提错误 → 已撤回**                     | —                             | 撤回    | `enqueue` 1,999 / **`dedupe` 1,960（98%）**：扇出已用 `jobId` 去抖+合并，非缺陷                         |

**已被证伪、不必修的**（避免误导后续排查）：

- 400 的 SQL 注入尝试（`aspirin'`、`SLEEP(3)`）均在 zod 层 400 —— **不是**校验缺口。
  但要注意：这个 400 也意味着 **REPORT §E3 的"不可注入"结论并不成立**——sqlmap 与手工探针
  当时打的都是 `?query=…&limit=…`，被 `.strict()` 在进业务层之前挡下，从未触达搜索 SQL。
  本轮把探针参数改为契约的 `q` / `pageSize` 后复测：payload 全部 **200**（不再 400），
  `SLEEP(3)` 耗时 0.13 s 未执行、`DROP TABLE` 无效果——**这次才是真实的"不可注入"证据**。
- `CacheHealthIndicator` 已有 1.5 s 硬超时（`PROBE_TIMEOUT_MS`），REPORT §F5 的"health 12 s 超时"在当前代码上**已不是**该指标的行为。
- 内存无泄漏：45 h 运行 RSS 418 MB，与压测基线 ~500 MB 同量级。

---

## 2. 逐项：证据 / 定位 / 修法

### D1 健康检查被自己限流（最高价值、修复最便宜）

**证据**

```text
message="Handled exception: ThrottlerException: Too Many Requests [GET /api/v1/health 429]"
→ 计数 27,806（11-28 02:00–03:00Z 单个 3 h 桶内）
```

**根因定位**

- `src/app.controller.ts`：`@Public()` 有，**没有 `@SkipThrottle()`**。`live` / `ready` / `deep` 三个探针全部走 `RuntimeThrottlerGuard`。
- 对比：`suggestion` / `layouts` / `reports` / `clinic-summary` / `medicines` / `assistant` / `analysis` 共 **7 个控制器、13 处** `@SkipThrottle` / `@Throttle(...)` 已在用——说明这是**遗漏**，不是有意设计。
- `src/common/throttler/runtime-throttler.guard.ts` 与 `src/config/services/throttler.config.ts`：默认 `ttl=60_000 / limit=100`，且 `RuntimeThrottlerGuard` 会用 runtime-config 快照**逐请求覆盖**该值。压测中把 limit 抬到 schema 上限 1000 仍会被限流（REPORT §0 已记载）。
- 关键矛盾：**探针是高频、机器驱动、按 IP 共享桶**。一个 ready 探针 1 s 一次 + VM 抓取 + 压测端，很容易把同一个 IP 的桶打满 → **就绪探针收到 429** → 编排器把实例摘除或重启。这是"观测/探针把自己的服务判死"的经典自伤。

**修法**

1. `src/app.controller.ts` 类级加 `@SkipThrottle()`（三个探针一并豁免）。
2. 端到端守卫：在 `test/` 增加一条 e2e，`for i in 1..N` 连打 `/health/ready`，断言**不出现 429**（N > 默认 limit）。
3. 顺带确认 `/metrics` 端点同样豁免（见 D5 一并处理）。

**验收**：`logs` 查询 `message:"Too Many Requests"` 计数为 0；`/health/ready` 在 limit+1 次连打下全部非 429。

---

### D2 限流存储：运行时无降级，且"降级分支"是死的

**证据**：11-28 Redis 被停（REPORT §F5），`connect ECONNREFUSED 127.0.0.1:6379` 共 **1,000** 条。

**根因定位**（`src/config/services/throttler.config.ts`）

```ts
try {
  const mod = await import('ioredis');
  options['storage'] = new RedisThrottlerStorage(new RedisCtor(clientOptions));
} catch (error) {
  logger.warn(... falling back to in-memory storage ...);
}
```

- `new Redis(...)` **不会同步抛错**（ioredis 惰性连接）。所以这个 `catch` 在"Redis 不可达"时**几乎永不触发** → 以为自己在降级，实际没有。
- `RedisThrottlerStorage.increment()`（同文件 L39-85）对 `pttl / incr / pexpire / set / del` **没有 try/catch**。Redis 一挂，这些 Promise reject → `ThrottlerGuard.canActivate` reject → **每个请求 500**。
- 也就是说：Redis 抖动 = **全站 5xx**，而不是"限流失效"或"退回内存桶"。这与该文件 L134-136 注释的意图（"失败要快速可见"）方向相反——可见 ≠ 让业务请求失败。

**修法**

1. `increment()` 整体包 try/catch：捕获后 `logger.warn` 一次（带节流，避免每请求刷屏），然后**退化为内存桶**（进程内 Map + 单飞），保证限流不成为可用性放大器。
2. 增加"存储健康"探针：连续 K 次失败后把 `ThrottlerStorage` 永久切到内存实现并记一条 error 日志（一次性，不逐请求）。
3. 导出计数器 `throttler_storage_failures_total{backend}`，让"降级发生了"可被告警（现在完全不可见）。

**验收**：停 Redis 60 s，业务接口返回 **2xx/429**（不再是 500），且 `throttler_storage_failures_total` 有增量。

---

### D3 Outbox：事务内做外部 I/O + 轮询无重入保护

**证据**

```text
Outbox poll cycle failed: Transaction API error: Unable to start a transaction in the given time.   → 247
Unable to start a transaction ...                                                                  → 294
Fan-out to {analysis, suggestion-recompute, report-cache-invalidation}#... failed: maxRetriesPerRequest   → 159
```

**根因定位**（`src/common/events/domain-events-outbox.service.ts`）

1. **`onModuleInit` 用裸 `setInterval` 每 5 s 拉一次，没有 in-flight 标志**：

```ts
this.timer = setInterval(() => {
  void this.safePublishPending();
}, OUTBOX_POLL_INTERVAL_MS);
```

一轮最多 `OUTBOX_BATCH_SIZE = 50` 行、**每行一个 `$transaction`**。一旦某轮耗时 > 5 s（实测被连接池拖到 30 s 量级），后续轮次**层层叠加**，每层都要新连接 → 池被自己耗干 → `Unable to start a transaction in the given time`，并级联到业务请求。

2. **`dispatchOne()` 在 DB 事务里调 `fanOut()`，而 `fanOut()` 会 `queue.add()`（Redis I/O）**：

```ts
return this.prisma.$transaction(async (tx) => {
  ...
  if (row.dispatched_at == null) { await this.fanOut(row); }   // ← Redis 入队发生在事务内
  ...
});
```

而 `src/common/events/prisma-transaction.runner.ts` 的文件头**明文规定**：

> "2. **Outbox joins, side effects do not.** Queue enqueue and cache invalidation stay outside (they are not rollback-able and must not turn a committed write into a failed one)"

**代码与自身声明的规则相矛盾**。事务在等 Redis 往返的整段时间里占着一个 PG 连接，`SELECT ... FOR UPDATE SKIP LOCKED` 的行锁也被拉长。

**修法**

1. `setInterval` 回调内加 `if (this.cycleInFlight) return;` + `finally { this.cycleInFlight = false; }`，把"重叠轮次"从根上消除。
2. 重构 `dispatchOne`：事务只做 `claim（FOR UPDATE SKIP LOCKED）+ 写 dispatched_at`，**提交后**再在事务外 `fanOut()`；把"入队成功但未落 `published_at`"的窗口交给下一次轮询的幂等扇出（`jobId = ${eventId}:${jobName}:${queue}` 已保证不重复建任务，见 `domain-events-fanout.service.ts`）。
3. 把 `OUTBOX_BATCH_SIZE` 从 50 降到更小的值（如 10）并改为"上一轮未完则跳过"，让单轮最坏耗时可控。

**验收**：`message:"Outbox poll cycle failed"` = 0；`Unable to start a transaction` = 0；在人为把 PG 池压到 1 连接时，业务请求 p95 不劣化。

---

### D4 "Slow query detected" 名不副实，把事件循环饥饿误诊为数据库慢

**证据**：10,714 条，`min 500.46 ms / max 138,028 ms / avg 28,888 ms`，**只有 11-28 一天**。

而 SQL 全是**不该慢**的（按 `query` 分组，计数最高的 12 条）：

| 次数  | SQL 形态                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------ |
| 885   | `records` WHERE `user_id=$1 AND deleted_at IS NULL AND occurred_at BETWEEN $2 AND $3` ORDER BY `occurred_at, created_at` |
| 862   | `SELECT user_id, timezone FROM user_profiles WHERE user_id IN ($1) OFFSET $2`（PK 查找）                                 |
| 845   | `SELECT id FROM users WHERE id=$1 AND deleted_at IS NULL LIMIT $2 OFFSET $3`（**主键等值**）                             |
| 739   | `health_event_medicines WHERE event_id IN ($1) OFFSET $2`                                                                |
| 455×2 | `dose_logs` 区间 + `COUNT(*)`                                                                                            |
| 447   | `COUNT(*) FROM (SELECT id FROM records ... OFFSET $4) AS sub`                                                            |

**根因定位**（`src/prisma/prisma.service.ts` L92-105）

```ts
this.$on('query', (e) => {
  if (e.duration >= this.slowQueryThresholdMs) {
    this._logger.warn(
      { durationMs: e.duration, query: e.query, target: e.target, traceId },
      'Slow query detected',
    );
  }
});
```

- Prisma 的 `QueryEvent.duration` 是**从发出到收到**的墙钟时间。事件循环被占死时（REPORT §X4b：主线程 74% 空转、`STAT=Rl`），查询在 **libuv 队列里排队**的时间被完整计入 → 一条主键查询报 138 s。
- REPORT §X4b 已独立得出同一结论："这是事件循环被占死后查询排队等待的假象，不是 SQL 慢"。
- **危害**：运维看到"10,714 条慢查询、平均 29 s"，第一反应是调 Postgres / 加索引。方向完全错了。而真正的信号（事件循环卡死）在指标侧只有 `nodejs_eventloop_lag_p99_seconds`，且该值在采样时是 10 ms——**没有留存在 11-28 尖峰上的任何证据**（指标只保留瞬时，未落盘长历史）。

**修法**

1. 日志语义改正：消息改为 `Prisma query exceeded threshold (includes event-loop queueing)`，并在同一行附 `eventLoopUtilization` / 当时的 `nodejs_eventloop_lag` 快照，让"排队 vs 真慢"一眼可分。
2. 新增直方图 `prisma_query_duration_seconds{model,operation}`（Prisma 7 的 `$extends` query hook 可拿到 `model/operation`），让慢查询成为**可 rate / 可 quantile** 的指标，而不是只能 grep 的日志。
3. 新增 `nodejs_eventloop_lag_p99_seconds` 的 `max_over_time(...[1h])` 告警规则（Grafana 告警），因为"卡死"是可自愈/不可自愈的分水岭。

**验收**：Grafana 上 `histogram_quantile(0.95, prisma_query_duration_seconds)` 与 `max_over_time(eventloop_lag_p99[1h])` 两条曲线可同时出现，且慢查询日志条数与该直方图 >500 ms 的计数一致。

---

### D5 观测盲区：健康检查与 `/metrics` 被同时踢出指标和链路

**证据**

- `src/common/metrics/metrics.utils.ts`：

```ts
const SKIP_PATH_PATTERNS = [/^\/metrics$/, /^\/api\/v1\/health/];
```

→ `/api/v1/health*` **不进** `http_requests_total` 与 `http_request_duration_seconds`。实测：`count(http_requests_total{route="/api/v1/health"})` = **EMPTY**。

- 结果：**27,806 次 429 在指标侧贡献了 0 个数据点**。整场"探针被限流"必须靠读日志才能发现。
- 链路侧同样缺失：拉取 1,000 条 trace，只有 **20** 个 HTTP span，且全部是 `url.path=/metrics`（`user_agent=vm_promscrape`）或 `/mcp`（`Infrawatch` 扫描器）。**业务请求（`POST /api/v1/user/record` 2,001 次、`GET /api/v1/medicines` 7,557 次）一条 trace 都没有。**

**为什么这是缺陷而不是"省基数"**：健康检查是"服务是否可用"的唯一机器信号。把它从指标里删掉，等于在最需要它的时刻（服务不健康时）失去它。基数问题应当用**采样或独立计数器**解决，而不是删除。

**修法**

1. `shouldSkip` 只保留 `/metrics`。
2. 健康检查单独用**低基数、无 route 标签**的计数器 `health_probe_total{endpoint,status}` 与 `health_probe_duration_seconds`，避免 `route` 标签爆炸。
3. 确认 HTTP 埋点对**业务路由**真的生效（D6 一并解决）：目前 `http_request_duration_seconds_count` 合计 11,296，其中 7,557（67%）是那个恒定 400 的搜索端点——噪声把真实分布挤掉了。

**验收**：`health_probe_total` 有数据；`histogram_quantile(0.95, ...{route="/api/v1/user/record"})` 能返回数值。

---

### D6 Trace 被 BullMQ 轮询噪声淹没（业务链路不可用）

**证据**（300 条 trace 抽样，3,594 span）

| span 数         | operation                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| 498             | `prisma:client:db_query`                                                                                       |
| 417             | `evalsha`（ioredis）                                                                                           |
| **388**         | **`moveStalledJobsToWait suggestion-copy-generation`**                                                         |
| 249×6           | `pg.query:BEGIN` / `prisma:client:transaction` / `pg-pool.connect` / `SELECT` / `COMMIT` / `start_transaction` |
| 21              | `GET`（HTTP，全为 `/metrics` 与扫描器）                                                                        |
| 13 / 11 / 3 / 2 | `add <queue>.<job>`                                                                                            |

- BullMQ worker 的 `moveStalledJobsToWait` 每 30 s 每队列跑一次，**每次都开一个新的 root trace**（`references: CHILD_OF` 到自身轮次），14 个队列 → 每天数万条无价值 trace。
- 业务 HTTP 请求**没有 trace**，导致"链路"这一路数据实际上**无法用于定位请求慢**——只能看到后台工作器的内部循环。

**修法**

1. 在 tracing 初始化里对 BullMQ/ioredis 的**内部轮询**做过滤：`moveStalledJobsToWait`、`evalsha`（无 `db.query.text` 命中的）、`add` 的 span 降级为"仅当父 span 存在业务上下文时才导出"；或改用 `SpanProcessor` 丢弃 `operationName` 命中白名单的 root trace。
2. 确保 HTTP 埋点覆盖业务路由（与 D5 同源）。当前 `@opentelemetry/instrumentation-http` 版本 0.221.0 已生效（`/metrics` 有 span），所以问题在**导出/采样策略**而非插桩缺失。
3. 复核 `OTEL_TRACES_SAMPLER`：`DEPLOY-SYSTEM-INFO.md` 记载 `traceidratio=0.1`，但 `/metrics` 抓取被 100% 记录而业务请求为 0，说明采样/过滤规则与预期不一致，需在启动时打印实际 sampler 与最终过滤配置。

**验收**：`/select/jaeger/api/traces?service=lucent` 抽样 100 条中，业务路由 HTTP span ≥ 90%，`moveStalledJobsToWait` 为 0。

---

### D7 日志落盘 at-most-once：超时即丢，且丢的那批正是故障现场

**证据**：`VictoriaLogs ingest failed: VictoriaLogs ingest timed out` **151** 条（另有非 2xx 分支）。

**另一条独立佐证：日志管线在采样时刻已经"停在过去"**。取证时指标完全实时（`http_requests_total` 时间戳 = 采样前数秒），但 VictoriaLogs 的**最新一条日志停在 09:41（本地）、比实时晚约 9.3 h**；当日增量也明显偏低：

```text
日志最新 _time : 2026-11-30T01:25:09Z   (本地 09:25)
指标时间戳     : 2026-11-30T02:40:24Z   (本地 10:40)   ← 指标是活的
```

对照 3 h 桶：10-31 到 11-27 每天约 8–200 条（极低流量），11-28 峰值 28,018/3h，11-29 仅 0–54，11-30 只有 25。**低流量下仍然延迟 9 h，说明不是"没日志可发"，而是发送链路卡住或批处理未触发**——这与 `flush()` 在 `_write` 里依靠 `timer.unref()` 的 5 s 定时器有关：进程空闲、日志稀少时若定时器已 `unref` 且无新写入触发，缓冲区会一直不被冲刷。

> 这两点合起来才是 D7 的完整形态：**高峰期因超时丢批次（151 次），低峰期因缓冲不冲刷而滞留**。原来的实现两边都不可靠。

**修法补充**：除下面的有界重试外，`_final`/`_write` 之外增加一个"兜底 flush"——例如每 N 次写入后或最长 T 秒内**无论是否有新写入**都必须尝试冲刷一次（不依赖 `unref` 定时器作为唯一触发点），并导出 `victorialogs_buffer_age_seconds` 直方图用于告警"最老未发送条目已滞留多久"。

**根因定位**（`src/common/logger/victorialogs-stream.ts` L130-168）

```ts
const body = `${this.buffer.join('\n')}\n`;
this.buffer = [];            // ← 先清空
...
req.on('error', (err) => { this.onWarn(`VictoriaLogs ingest failed: ${err.message}`); });  // ← 批次已丢
req.on('timeout', () => { req.destroy(new Error('VictoriaLogs ingest timed out')); });
```

- 批次在发请求**之前**就从 buffer 里移除；失败时既不回填、不重试、也不计数 → 静默丢失。
- 讽刺的是：**丢日志的时刻正是进程卡死/依赖不可用时**，也就是最需要这些日志的时刻（11-28 那 18k 条/3h 的高峰期）。
- 失败只走 `onWarn`，没有指标；`log-shipping 丢了多少` 完全不可知。

**修法**

1. 失败时把批次**放回队首**并做有界重试（如 3 次，指数退避），超过上限才丢，且丢弃时 `++dropped` 计数。
2. 加一个有上限的环形缓冲（如 10,000 行），避免 VictoriaLogs 长时间不可用导致内存无约束增长——**必须同时有上限和丢弃计数**，否则是在用可用性换可观测性。
3. 导出 `victorialogs_dropped_lines_total` 与 `victorialogs_flush_failures_total`，并入 Grafana 看板。

**验收**：拔掉 VictoriaLogs 30 s，`victorialogs_dropped_lines_total` 可见增量，恢复后日志不出现时间空洞（除被计数的丢弃）。

---

### D8 `records` 列表查询：ORDER BY 含未被索引的 `createdAt`

**证据**（慢查询第 1 名，885 次）

```sql
SELECT ... FROM "public"."records"
WHERE user_id = $1 AND deleted_at IS NULL AND occurred_at >= $2 AND occurred_at <= $3
ORDER BY occurred_at ASC, created_at ASC
LIMIT $4 OFFSET $5
```

索引（`prisma/models/record.prisma`）：`@@index([userId, occurredAt, occurredTime])`、`@@index([userId, deletedAt])`、`@@index([userId, kind])`……

- `ORDER BY` 的第二列 `created_at` **不在任何索引里** → PG 必须把窗口内所有行取回并**排序**，`LIMIT` 无法提前截断。
- 叠加 `OFFSET` 分页 → 深翻页是 O(offset)。计数走 `COUNT(*) FROM (SELECT id ... OFFSET $4) AS sub`，`OFFSET` 对计数毫无意义却仍在执行。
- 注：11-28 当天这条 SQL 的 885 次"慢"主要是 D4 的排队假象；但**排序 + OFFSET** 是独立于事件的真实劣化因素，用户记录越多越明显。

**修法**

1. 加复合索引 `@@index([userId, deletedAt, occurredAt, createdAt])`，让 `WHERE + ORDER BY` 完全走索引（一次迁移即可，属低风险改动）。
2. 把 `ORDER BY occurred_at, created_at` 改成仅按 `occurred_at`（若 `created_at` 只是为了稳定排序，可用 `id` 兜底或直接用 `occurred_at, id`，并把 `id` 纳入索引）。
3. 列表端点改为 **keyset 分页**（`WHERE (occurred_at, id) > (:lastOccurredAt, :lastId)`），去掉 `OFFSET`；计数与列表分离，不要在分页事务里跑带 `OFFSET` 的 `COUNT`。

> **实施记录（2026-11-30）**：第 1 条已落地（迁移
> `20261130120000_add_records_range_read_index`）。实施时核对了原计划的三点：
>
> - 「日均 885 次」是误读——885 是 30 天内该 SQL 形状的**总**出现次数，不是日均。
> - 第 2 条**不做**：`created_at` 是同一 `occurred_at` 内的稳定次序（同一天多条记录需要它才能确定性排序），
>   去掉会改变 API 排序契约。
> - 第 3 条**不做**：`listFactsInRange` 是**读模型内部**的 `take: MAX_READER_FACTS` 取数，
>   不暴露分页，也不跑 `COUNT`/`OFFSET`。真正带 `OFFSET` 的是其它列表端点，属独立改造。

**验收**：`EXPLAIN (ANALYZE, BUFFERS)` 上首次查询出现 `Index Scan` 且**无 `Sort` 节点**；深翻页（offset=10000）p95 与首屏同一量级。

---

### D9 契约残留：`GET /api/v1/health` 在 spec 里存在，在代码里不存在

**证据**

- `docs/reference/generated/openapi.json` 含 `"/api/v1/health"` → `operationId: "getHealth"`，`200/503` 两个响应，描述 "Service is ready; all critical dependencies are up."。
- `src/app.controller.ts` 只注册 `live` / `ready` / `deep`。
- 全仓 grep `getHealth`：只命中 `getHealthEvent`（health-events 控制器）。**没有任何 `getHealth` operation**。
- 该文件最后一次生成是 `4ef99093`（11-27），HEAD 已在 `328889ac`（11-29）。

**危害**：`export:openapi` 的"响应 schema 路径与真实 operation 对账"能拦住**新增**不一致，但拦不住**控制器被删除/改名后残留的 operation**。下游（Flutter 生成客户端、Lumine 的 `lucent-api.ts`、Go 绑定）会继续暴露一个必然 404 的 `getHealth`。

**修法**

1. 在 `export:openapi` 的对账逻辑里补一条**反向**校验：spec 中每个 `path+method` 必须能对应到实际注册的路由；无对应则失败退出。
2. 重新生成契约并向下游传播（`pnpm export:openapi` → `Luminous` 的 `dart run scripts/contract/bootstrap.dart` → `Luminary/apps/lumine` 的 `pnpm contract`）。

**验收**：`docs/reference/generated/openapi.json` 不再含 `operationId: getHealth`；反向校验脚本在人为插入假 operation 时 exit 1。

---

### D10 搜索端点参数名与自家运维脚本不一致 → 400 淹没真实错误

**证据**

- 契约与代码一致：`GET /api/v1/medicines` 的参数是 **`source` / `q` / `page` / `pageSize`**（`docs/reference/generated/openapi.json` 与 `src/modules/medicines/adapters/http/dto/source.ts` 的 `medicineSearchQuerySchema`，且 `.strict()`）。
- 实际流量：`GET /api/v1/medicines?query=aspirin&limit=5` → 恒定 **400**（7,557 次，占全部被度量请求 **67%**）。
- 来源已确认是自家工具：`ops/stress-test/attack/e3-sqli.sh`（sqlmap）与 **`ops/stress-test/probe-targets.sh` L42** 都用 `query=` / `limit=`。

**这不是客户端 bug，是工具链漂移**，但后果实质性：`probe-targets.sh` 作为**运维探针**恒返回 400，等于长期在"报错"，而 7,557 次 400 把 `http_requests_total` 的错误率、Grafana 的错误面板全部污染——真正的 401/500 会被这个底噪盖住。

**修法**

1. 修 `probe-targets.sh` 等脚本改用 `q` / `pageSize`（并加一条断言：探针响应必须 200，否则脚本非零退出）。
2. 在 `.strict()` 的 400 响应体里带上 `allowedKeys`（zod 的 `unrecognized_keys` 已有信息，只需透出），让"参数名写错"能自解释。这属于 **ADR-0012** 错误契约的细化，不改变状态码。
3. 评估是否为 `query` / `limit` 加**弃用别名**（读起来更自然，且与 OpenAPI 里其它端点的 `limit` 命名一致——`/medicines/{id}/network`、`/admin/*`、`/suggestion/history` 都用 `limit`）。若加，需 `pnpm export:openapi` 并同步下游。

**验收**：`probe-targets.sh` 返回 200；`sum(http_requests_total{route="/api/v1/medicines",status="400"})` 归零。

> **实施记录（2026-11-30）**：第 1 条已落地，`probe-targets.sh` 与 **`attack/e3-sqli.sh`** 都改为
> `q` / `pageSize`，并给 probe 加了"非 200 即非零退出"的断言。对生产实测对照：
> 旧参数 `?query=aspirin&limit=5` → **400**；新参数 `?q=aspirin&pageSize=5` → **200**。
>
> **顺带发现一个更严重的连锁问题**：`e3-sqli.sh` 用的也是错误参数，所以 2026-11-28 那轮
> SQL 注入测试实际打的是一个恒 400 的 URL——sqlmap 报"not injectable"，
> 但那只证明"未知参数被拒"，**从未触达搜索逻辑**。REPORT §E3 的结论因此无效。
> 参数改正后复测：`aspirin'`、`1;DROP TABLE users--`、`aspirin' AND SLEEP(3)--` 全部
> 返回 **200**（终于进了 handler），`SLEEP(3)` 耗时 0.13 s 未执行、DROP 无副作用——
> **弃用别名与 `allowedKeys`（第 2、3 条）不在本轮做**：现在参数名已与契约一致，
> 400 的来源消失；透出 `allowedKeys` 属错误契约改动，需单独走 ADR-0012 的评审。

---

### D11 单事件扇出三队列的写放大

**证据**：`today_suggestion_recompute_enqueue_total` = **1,999**；`Fan-out to {analysis,suggestion-recompute,report-cache-invalidation}#event-trigger failed` 各 **35** 次（同一 `daily-record.changed` 行）。11-28 写入 2,800 条记录 → 每条触发 3 条扇出。

**性质**：不是 bug，是**耦合过紧**的信号——一次 `daily-record.changed` 同时驱动分析、建议重算、报告缓存失效。在 D3（outbox 无重入保护）存在时，这个 3 倍放大直接把连接池打穿。

**修法（排在 D1–D3 之后）**：

1. 短期：给 `suggestion-recompute` 的入队加**去抖/合并**（同一 `userId+date` 在 N 秒内只入队一次，用 `jobId` 天然去重即可）。
2. 中期：把 `report-cache-invalidation` 从事件扇出改为**读时惰性失效**（按 `max(updatedAt)` 比对），它本质是缓存一致性问题，不必是写路径上的同步扇出。

> **实施记录（2026-11-30）：本条前提错误，不需要修。** 去抖**早已实现**且生产上确实生效：
> `queue.service.ts` 用 `buildRecomputeJobId(userId, localDate)` 作 `jobId`，命中已有任务时
> `updateData` 合并并 `changeDelay(RECOMPUTE_DEBOUNCE_MS = 1000)`。生产实测计数器
> **enqueue = 1,999 / dedupe = 1,960**，即 **98% 的入队被合并掉**，真正落到执行层的只有 39 次。
>
> 我最初把「1,999 次入队 vs 2,800 条写入」读成了写放大，实际两者不是同一口径：入队计数的是
> **尝试**（每次写都可能触发一次 attempt），合并发生在 attempt 之后。D11 归零。
>
> 剩下真正值得做的是第 2 条（`report-cache-invalidation` 读时惰性失效），但它属架构调整、
> 且没有可观测证据表明它在成本上构成问题（该队列 waiting/active 长期为 0），因此**不列入本轮**。

**验收**：~~压力下 `today_suggestion_recompute_enqueue_total` 的增速 ≤ 写入条数~~ —— 改为：
`dedupe / enqueue ≥ 0.9`（当前 0.98），且 `bullmq_waiting_jobs{queue="suggestion-recompute"}` 不积压。

---

## 3. 执行顺序（每步都可独立上线、可回滚）

**阶段 A：止血（1–2 天，纯代码，低风险）**

- A1 `src/app.controller.ts` 加类级 `@SkipThrottle()`（D1）
- A2 `src/common/metrics/metrics.utils.ts` 的 `shouldSkip` 只保留 `/metrics`，并新增 `health_probe_*` 指标（D5）
- A3 `src/common/throttler/` 的 Redis 存储加运行时降级 + `throttler_storage_failures_total`（D2）
- A4 修 `ops/stress-test/probe-targets.sh` 的参数名并加非零退出断言（D10，仓库外但需一并改）

> A1–A3 都改变**可观测行为**，A2 会让指标基数上升。A2 上线后需观察 24 h 的 `/metrics` 大小与 VM 内存（监控机仅 1.6 GiB）。

**阶段 B：消除放大（3–5 天，中等风险，需压测回归）**

- B1 Outbox：加 in-flight 守卫；把 `fanOut()` 移出事务（D3）—— **这是本计划风险最高的一步**，会改变"入队成功但未落 published_at"窗口的处理方式，必须用 `npm` 级幂等（`jobId`）与一次针对性压测验证无重复投递
- B2 慢查询语义 + `prisma_query_duration_seconds` 直方图（D4）
- B3 VictoriaLogs 落盘加有界重试 + 丢弃计数（D7）
- B4 Trace 噪声过滤 + 采样复核（D6）

**阶段 C：契约与索引（1–2 天，可与 B 并行）**

- C1 `records` 复合索引迁移 + keyset 分页（D8）—— 需在 11-28 备份（`ops/backup/20261103-200208/`）之外的**新备份**上先跑 `EXPLAIN` 验证
- C2 `export:openapi` 反向校验 + 重新导出 + 下游三处重新生成（D9）
- ~~C3 `suggestion-recompute` 去抖（D11）~~ —— 复核后撤回：去抖已实现，生产合并率 98%

**阶段 D：验收与固化**

- D-1 用 Grafana 告警固化三条"这次失明"的信号：`health_probe_total{status="429"}` > 0、`throttler_storage_failures_total` > 0、`victorialogs_dropped_lines_total` > 0
- D-2 把"探针不得被限流"写成 e2e（防止 A1 被后人删掉）
- D-3 回归：重跑 `ops/stress-test/biz/x4-sse-exhaust.sh` 与 `x2-queue-flood.sh`，确认 D3 修好后 429/慢查询/`Unable to start a transaction` 均不出现

---

## 4. 验收口径（可直接复制到 Grafana / 日志查询）

| 缺陷    | 验收查询                                                                                                                    | 期望                                              |
| ------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| D1      | LogsQL `message:"Too Many Requests"`                                                                                        | 0                                                 |
| D2      | 停 Redis 60 s 期间业务接口状态码分布                                                                                        | 无 5xx                                            |
| D3      | LogsQL `message:"Outbox poll cycle failed"` / `"Unable to start a transaction"`                                             | 0 / 0                                             |
| D4      | `histogram_quantile(0.95, prisma_query_duration_seconds)` 与 `max_over_time(nodejs_eventloop_lag_p99_seconds[1h])` 同时可见 | 两条曲线存在且相关                                |
| D5      | `count(http_requests_total{route="/api/v1/health"})`；`health_probe_total`                                                  | 前者可为 0，后者必须 > 0                          |
| D6      | Jaeger `?service=lucent` 抽样 100 条                                                                                        | 业务 HTTP span ≥ 90%，`moveStalledJobsToWait` = 0 |
| D7      | `victorialogs_dropped_lines_total`                                                                                          | 拔线 30 s 有增量，恢复后无未计数空洞              |
| D8      | `EXPLAIN (ANALYZE, BUFFERS)` on records 列表                                                                                | `Index Scan`，无 `Sort`                           |
| D9      | `grep getHealth docs/reference/generated/openapi.json`                                                                      | 无命中                                            |
| D10     | `sum(http_requests_total{route="/api/v1/medicines",status="400"})`                                                          | 0                                                 |
| ~~D11~~ | 撤回：实测 `dedupe / enqueue` = 1,960 / 1,999                                                                               | ≥ 0.9（当前 0.98）✓                               |

---

## 5. 明确不做 / 推迟

- **不改 `records` 的软删除语义**：`deleted_at` 已进入索引组合，属正确设计。
- **不给健康检查加 Redis 依赖降级**：`CacheHealthIndicator` 已有 1.5 s 硬超时，当前行为可接受（REPORT §F5 的 12 s 是旧版本）。仅需在 D2 修完后复核一次就绪探针在 Redis 掉线时的耗时。
- **不动 `CacheHealthIndicator` 的重试策略**。
- **不引入 OpenTelemetry Collector**：当前 `10428` 直收即可满足；D6 的过滤在进程内 `SpanProcessor` 完成，不需要新增基础设施。
- **不在本计划里处理 REPORT 已列出的部署形态问题**（PDF 全局串行 D5、`export/async` 假异步 D6、Redis 单点 D2、裸机 root D4）：那些属部署/架构改造，已由 `plans/2026-11-28-stress-chaos-perf-test.md` 与 `plans/2026-11-28-full-spectrum-adversarial-campaign.md` 覆盖，本计划只负责**观测面能证明的代码层缺陷**。

---

## 6. 取证脚本（复现本计划所有数字）

所有查询均只需对 `47.94.95.42` 的四个端口直连（Basic Auth 用 `deploy-secrets/阿里云.env` 的 `METRICS_USER` / `METRICS_PASSWORD`，Grafana 用 `GRAFANA_ADMIN_PASSWORD`）。

```bash
# 日志总体分级
curl -s -u "$U:$P" -G 'http://47.94.95.42:9428/select/logsql/stats_query' \
  --data-urlencode 'query=* | stats by (level) count()'

# Top 消息（含 D1 / D10 / D4 / D3 的全部计数）
curl -s -u "$U:$P" -G 'http://47.94.95.42:9428/select/logsql/stats_query' \
  --data-urlencode 'query=* | stats by (message) count() | sort by ("count(*)") desc | limit 40'

# 慢查询的真实分布（D4）
curl -s -u "$U:$P" -G 'http://47.94.95.42:9428/select/logsql/query' \
  --data-urlencode 'query=message:"Slow query detected" | stats count() as n, min(durationMs) as mn, max(durationMs) as mx, avg(durationMs) as av' --data-urlencode 'limit=1'

# 指标侧的健康检查盲区（D5）
curl -s -u "$U:$P" -G 'http://47.94.95.42:8428/api/v1/query' --data-urlencode 'query=count(http_requests_total{route="/api/v1/health"})'

# trace span 构成（D6）
curl -s 'http://47.94.95.42:10428/select/jaeger/api/traces?service=lucent&limit=1000&lookback=7d'
```

> 复现提示：LogsQL 的时间分桶用 `| stats by (_time:1h) count()`；`message~"..."` 这种写法会报 422，须用 `message:"..."`。
