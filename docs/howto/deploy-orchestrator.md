---
type: how-to
title: 上线与灰度：队列编排器
description: 队列编排器的上线与灰度。
status: stable
generated:
  by: 'team:backend'
  at: '2026-11-29T00:00:00Z'
x-lucent-owner: backend
---

# 上线与灰度：队列编排器

编排器（`apps/orchestrator`）是 BullMQ 队列的**调度层**：它不执行任务，只观察积压
并（在白名单内）写队列级并发上限。执行始终在 `apps/monolith` 的 Node worker 里。

本文只讲**怎么在线上用它**：怎么起、怎么灰度、怎么看结果、怎么回退。
机制、代码约束与选型理由见 `apps/orchestrator/README.md`。

## 一、它是什么、不是什么

| 是                                                 | 不是                                     |
| -------------------------------------------------- | ---------------------------------------- |
| 一个独立的 Go 容器（独立镜像、独立标签、独立发布） | 不是 app/worker 的另一个 command         |
| 只连 Redis，**不需要 DATABASE_URL**                | 不跑 prisma、不迁移、不读写业务表        |
| 可选组件，默认不启动                               | 不是部署的硬依赖；没有它 worker 照常工作 |

**并发是两层叠加的**：编排器写的是**队列级**上限（`bull:<queue>:meta` 的
`concurrency`），Node 的 `QUEUE_*_CONCURRENCY` 是**进程内**上限，实际取较小值。
所以编排器**只能收紧、不能放宽**——这一点决定了下面灰度的顺序。

## 二、启用顺序（三道门，逐道打开）

三道门刻意分开，任何一道不开都是「零变化」：

```
① 镜像存在       LUCENT_ORCHESTRATOR_IMAGE 有值（否则 compose 拒绝启动）
② 容器存在       --profile orchestrator    （否则 up -d 看不到它）
③ 它开始写       ORCHESTRATOR_ENABLED=true + 白名单非空（否则只读）
```

### 第 1 步：构建并推送镜像

在**仓库根**构建（构建上下文必须包含 `go.work`）：

```bash
docker build -f apps/orchestrator/Dockerfile \
  -t <your-registry>/lucent-orchestrator:sha-<short> .
docker push <your-registry>/lucent-orchestrator:sha-<short>
```

镜像约 10 MB（静态链接、Alpine 基底）。它**与 app/worker 的镜像无关**，可以单独
发布、单独回滚。

### 第 2 步：服务器上配置 `.env`

```bash
# 独立镜像标签，与 LUCENT_IMAGE 无关
LUCENT_ORCHESTRATOR_IMAGE=<your-registry>/lucent-orchestrator:sha-<short>

# 第一轮只读：ENABLED=true 但白名单为空 → 只观察，不写任何队列状态
ORCHESTRATOR_ENABLED=true
```

> `ORCHESTRATOR_QUOTA_*` 留在 compose 的 environment 里，**不要**写进 `.env`
> —— 它们有安全默认值（`MIN=1`、`MAX=4`、阈值 20、宽限 2 分钟），
> 需要手调的只有下面灰度时逐条加的队列名。

### 第 3 步：起容器（只读）

```bash
docker compose --profile orchestrator up -d orchestrator
docker compose --profile orchestrator ps orchestrator
docker compose logs -f orchestrator
```

预期日志：

```
{"level":"INFO","msg":"quota tuning disabled","hint":"set ORCHESTRATOR_QUOTA_QUEUES ..."}
{"level":"INFO","msg":"probe listening","addr":"0.0.0.0:3100",...}
```

`quota tuning disabled` 是**正确**的：这一轮验证的是「能不能读到积压」，
而不是「能不能改配额」。

### 第 4 步：核对只读观察

```bash
curl -s http://127.0.0.1:3100/metrics | grep orchestrator_queue_waiting_jobs
```

对照 Redis 的真实长度（把队列名换成你要核对的）：

```bash
docker compose exec redis redis-cli -a "$REDIS_PASSWORD" llen "bull:clinic-summary-pdf:wait"
```

两者应一致。同时确认 `orchestrator_queue_load_failures{queue="..."}` 全为 0
——非 0 表示某条队列读不到（名字拼错、队列不存在、前缀不对）。

**这一轮必须确认「什么都没改」**：

```bash
docker compose exec redis redis-cli -a "$REDIS_PASSWORD" hget "bull:clinic-summary-pdf:meta" concurrency
# 应为空（或与上线前一致）
```

### 第 5 步：接入监控

把 `3100` 加入监控机的抓取目标（与 `3000`、`3001` 同一条流程）：

- `job="lucent-orchestrator"`，`service="lucent-orchestrator"`
- 安全组**只放行监控机出口 IP**，与 `9100`/`3001` 同一处置
- 指标名以 `orchestrator_` 前缀，不与 Node 侧的 `bullmq_*` 冲突

### 第 6 步：逐队列灰度（每次一条）

对每条队列重复：

1. **先查 Node 侧天花板**，这一步不能跳过：

   ```bash
   # 该队列在 Node 侧的进程内并发（运行时文档或 .env 的 QUEUE_*_CONCURRENCY）
   grep QUEUE_CLINIC_SUMMARY_PDF_CONCURRENCY .env
   ```

2. **把队列加进白名单，并如实填天花板**：

   ```bash
   # .env
   ORCHESTRATOR_QUOTA_QUEUES=clinic-summary-pdf
   ORCHESTRATOR_QUOTA_CEILINGS=clinic-summary-pdf=3
   ```

   `CEILINGS` 必须填该队列**实际生效**的 Node 并发。留空不会报错，但编排器会写
   一个 Node 达不到的值——症状是「调高了却没提速，且日志里什么都没有」。

3. **重启容器并核对三个数**：

   ```bash
   docker compose --profile orchestrator up -d orchestrator
   docker compose logs orchestrator | grep -E "quota (applied|unchanged|target clamped)"
   docker compose exec redis redis-cli -a "$REDIS_PASSWORD" hget "bull:clinic-summary-pdf:meta" concurrency
   ```

   期望：写进 Redis 的值 `= min(ORCHESTRATOR_QUOTA_MAX, CEILING)`。
   若日志出现 `quota target clamped by the Node worker ceiling`，说明天花板更小，
   此时**要提速就得同时调高 Node 的 `QUEUE_*_CONCURRENCY`**。

4. **观察一个采样周期（默认 30 秒）以上**，确认：
   - 队列在正常消费（`waiting` 在下降，不是停住）
   - 没有新增失败（`failed` 不涨）
   - `quota applied` 不频繁重复（频繁来回说明阈值设得太贴近常态积压）

5. **回退**（任何一步都可单独执行）：

   ```bash
   # 只回退这一条队列
   ORCHESTRATOR_QUOTA_QUEUES=            # 清空白名单 → 立刻停止调节
   # 只回退天花板钳制
   ORCHESTRATOR_QUOTA_CEILINGS=          # 清空 → 按 MAX 直接写
   # 整个进程停掉（不影响 worker）
   docker compose --profile orchestrator stop orchestrator
   ```

   清空白名单后，该队列**立刻回到 Node 自己调度**——`meta.concurrency` 会保留最后
   写入的值，但不再被改动。要彻底恢复原状：

   ```bash
   docker compose exec redis redis-cli -a "$REDIS_PASSWORD" hdel "bull:clinic-summary-pdf:meta" concurrency
   ```

## 三、什么时候它不该起作用

| 现象                                              | 原因                           | 处理                                                     |
| ------------------------------------------------- | ------------------------------ | -------------------------------------------------------- |
| 日志 `quota tuning disabled`                      | 白名单为空                     | 正常（只读模式）                                         |
| 日志 `quota target clamped ...`                   | 配额高于 Node 天花板           | 调高 `QUEUE_*_CONCURRENCY`，或接受这个值                 |
| `load_failures{queue}=1`                          | 读不到该队列                   | 查队列名拼写、`ORCHESTRATOR_REDIS_PREFIX`（默认 `bull`） |
| 写了配额但吞吐没变                                | 被 Node 天花板钳住             | 同上                                                     |
| `ORCHESTRATOR_ENABLED=false` 时起来了但什么都不做 | 设计如此                       | 改 true 才写                                             |
| 容器反复重启                                      | 配置非法（启动期校验会退出 1） | `docker compose logs orchestrator` 里有具体键名          |

## 四、边界（刻意不做的事）

- **不读写业务表**：compose 里**故意不给 `DATABASE_URL`**。它一旦能连库，
  「只做调度」这条边界就只能靠自觉。
- **不执行任务**：没有 `Worker`、不 `Add`、不取 job。执行始终在 Node worker。
- **不管 cron**：周期任务（retention / lifecycle / reminder）由 Node worker 的
  `upsertJobScheduler` 注册，api 角色已被排除（`factory.consumes` 守卫）。
- **不做鉴权**：`3100` 上只有 `/healthz` 与 `/metrics`，靠安全组收口，不加认证。
