---
type: how-to
title: 可观测性后端部署与切换
description: 用 OBSERVABILITY_SINK 在 OpenObserve / SigNoz / Grafana 之间切换 collector 出口。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-16T00:00:00Z'
x-lucent-owner: backend
---

# How-To: 可观测性后端部署与切换

用 `OBSERVABILITY_SINK` 切换本机 collector 的出口（OpenObserve / SigNoz / Grafana），
以及可选的 UI 栈（Victoria 监控机 vs Grafana LGTM）。

组件与编排拆分见 `monitoring/otel-collector/README.md`；
环境变量语义见 [environment-variables.md](../reference/environment-variables.md)。
本文只给操作步骤。

> 🔒 **用占位符，不写真实地址。** `<OO_HOST>` / `<监控机IP>` 与账号口令属运维信息，
> 只在服务器 `.env` 与私有笔记中维护。

## 零、先理解开关

链路是 **应用 → 本机 otel-collector → sink**。应用只认识 collector。

| 想做的事                     | 改哪里                                                                  | 要不要重启应用 |
| ---------------------------- | ----------------------------------------------------------------------- | -------------- |
| 换 sink（OO/SigNoz/Grafana） | `.env` 的 `OBSERVABILITY_SINK` + endpoint，`--force-recreate` collector | **不要**       |
| 改采样率                     | `processors.yaml` 的 `tail_sampling` + SIGHUP                           | 不要           |
| 自托管 lite UI               | `docker compose -f compose.monitoring.lgtm.yaml up -d`                  | 不要           |
| 现网 Victoria UI 栈          | `compose.monitoring.yaml`（与 sink 独立）                               | 不要           |
| 停掉 Victoria 日志直推       | `.env` 的 `VICTORIALOGS_URL` 置空 + 重启 app/worker                     | **要**         |

## 一、部署 OpenObserve

分机部署时 OO 在另一台机器，OTLP 离开本机，**必须 TLS**。

```bash
# 在 OO 机器上
docker run -d --name openobserve \
  -v /opt/openobserve/data:/data -e ZO_DATA_DIR=/data \
  -p 5080:5080 \
  -e ZO_ROOT_USER_EMAIL="<OO_ADMIN_EMAIL>" \
  -e ZO_ROOT_USER_PASSWORD="<OO_ADMIN_PASSWORD>" \
  -e ZO_COMPACT_DATA_RETENTION_DAYS=30 \
  o2cr.ai/openobserve/openobserve-enterprise:latest
```

要点：

- **数据目录必须挂卷**。不挂卷则重启即丢全部数据（含用户与看板）。
- **口令有复杂度要求**（8–128 位，含大小写、数字、特殊字符），不满足**引擎直接不启动**。
- `ZO_COMPACT_DATA_RETENTION_DAYS` **不要省**（见第二节）。
- 接口暴露面：`5080` 同时承载 UI 与 OTLP/HTTP，只放行 collector 所在机器的出口 IP。
- 镜像选择：`o2cr.ai/openobserve/openobserve-enterprise`（官方 quickstart 口径）与
  `public.ecr.aws/zinclabs/openobserve`（OSS）都要先确认 license 模式再定，不要默认
  “企业镜像 = 免费”。

拿到 OO 的鉴权头（`Data → Data sources → Custom` 页有现成片段）：

```bash
printf '%s:%s' '<OO_ADMIN_EMAIL>' '<OO_ADMIN_PASSWORD>' | base64
# → Authorization: Basic <base64>
```

## 二、设保留策略（上线当天必须做）

OpenObserve **默认保留 3650 天（10 年）**，`data_retention` 为 0 等于「永不删除」。
不设就是承诺永不删，磁盘会在几个月后**静默**打满 —— 这是整条链路里唯一没有报错、
没有计数器、只能靠人记得的一件事。

保留期解析顺序（v1.x）：**stream 设置 → 该类型 org 值 → org 默认 → 全局默认**。
一路都是 0 则永久保留。

- 全局：启动参数 `ZO_COMPACT_DATA_RETENTION_DAYS`，支持按信号分档
  （`30,logs:21,metrics:180`）。
- 逐流：UI `Streams → 某条流 → Stream Detail → Configuration → Data Retention (days)`。

验收看 **Stream Details 的 Time range 起点**，不要只看设置项回显。

## 三、填主站 `.env`

```dotenv
# 应用只指向本机 collector 的基地址，不带 /v1/traces
OTEL_ENABLED=true
OTEL_EXPORTER_MODE=bundled
OTEL_EXPORTER_OTLP_ENDPOINT=http://host.docker.internal:4318
OTEL_SERVICE_NAME=lucent-monolith
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production
OTEL_METRICS_EXPORTER=none          # 指标由 collector 抓 /metrics，不经 SDK

# collector sink（不是 app 的变量）
OBSERVABILITY_SINK=openobserve
OTEL_OPENOBSERVE_ENDPOINT=https://<OO_HOST>/api/<org>
OTEL_OPENOBSERVE_AUTH=Basic <base64(email:password)>
OTEL_OPENOBSERVE_STREAM=lucent

# Victoria 日志直推：不用则留空。
VICTORIALOGS_URL=
```

### 切到 Grafana LGTM（lite）

```bash
docker compose -f compose.monitoring.lgtm.yaml up -d
```

```dotenv
OBSERVABILITY_SINK=grafana
OTEL_SINK_ENDPOINT=http://<LGTM主机>:4318
```

然后 `docker compose --profile observability up -d --force-recreate otel-collector`。

### 切到 SigNoz

先按 SigNoz 文档装好自托管或 Cloud，再：

```dotenv
OBSERVABILITY_SINK=signoz
OTEL_SINK_ENDPOINT=http://<SigNoz_OTLP主机>:4318
```

重建 collector。本仓不附带完整 SigNoz 拓扑。

⚠️ 容器里的 `127.0.0.1` 指容器自己。`host.docker.internal` 仅在 Docker Desktop 自动可用；
Linux 原生 Docker Engine 要在 collector 服务上加
`extra_hosts: ["host.docker.internal:host-gateway"]`，或直接填宿主机内网地址。

## 四、起 collector

```bash
# 仓库根
docker compose --profile observability up -d otel-collector
curl -fsS http://127.0.0.1:13133/          # {"status":"Server available"}
docker compose logs --tail=20 otel-collector
```

⚠️ collector 需要读宿主机容器日志（filelog），compose 里已挂
`/var/lib/docker/containers:ro`。该目录通常归 root，**collector 必须以 root 运行**
（`--user 0:0`），否则报 `permission denied` 且一条日志都收不到。

## 五、验证三条信号

```bash
# 1) collector 自身计数：接收 = 发送，且失败为 0
curl -s http://127.0.0.1:8888/metrics | grep -E \
  'otelcol_(receiver_accepted|exporter_sent|exporter_send_failed)_(log_records|metric_points|spans)'
```

在 OO UI 的 `Streams` 页应看到：

| 信号    | 期望的流                                                          |
| ------- | ----------------------------------------------------------------- |
| logs    | `lucent`（type=logs）                                             |
| traces  | `default`（type=traces）                                          |
| metrics | `http_requests_total`、`bullmq_jobs_total` 等**业务指标各自成流** |

⚠️ 新流的 `doc_num=0` **不代表没收到**：数据先进 WAL，轮转成 Parquet 后才可搜索。
判据以 access log 的 `POST /api/<org>/v1/{logs,traces,metrics} 200` 与上一步的
`exporter_sent_*` 为准。

## 六、切回 Victoria

两步，缺一不可：

1. **trace**：`exporters.yaml` 取消 `otlphttp/victoria_traces` 注释 → 在
   `config.yaml` 的 `pipelines.traces.exporters` 里换成它 → 确保
   `OTEL_VICTORIA_TRACES_ENDPOINT` 非空 → SIGHUP。

   ⚠️ `otlphttp` exporter **即使不接入任何 pipeline，只要被加载就会校验端点**，
   空串直接让 collector 起不来（`at least one endpoint must be specified`）。
   只填值不接线、或接线但值空着，都会失败。

2. **日志**：`.env` 填回 `VICTORIALOGS_URL=http://<监控机IP>:9428/insert/jsonline`
   → 重启 app 与 worker。

   ⚠️ **两处同时开 = 每条日志投递两次**。要么直推 Victoria，要么走 collector 采集，
   不能都开。

日志字段不需要改查询：`victorialogs-stream.ts` 会把 OTLP 字段名
（`body` / `severityText` / `traceId` / `spanId`）映射回 Victoria 侧的
`message` / `level` / `trace_id` / `span_id`。

## 七、Victoria 下线顺序

前置：OO 连续 30 天数据完整，且**做过一次成功的切回演练**。

```
先只读 → 停写 → 停抓 → 保留卷 30 天 → 下线
```

每步之间至少隔一周；任何一步发现缺口就停在那一步，不要继续。

## 八、排错

数据没到时从应用这头往后查，每一步都有独立计数器，不要跳步：

1. 应用：`OTEL_ENABLED` 不是 `false`，端点是 collector 基地址。
2. collector 接收：`otelcol_receiver_accepted_*` 在涨。不涨 = 应用没发出来或地址错。
3. collector 导出：`exporter_sent_*` 涨而 `send_failed_*` 不动 = 已成功推给后端。
4. 后端：再看 OO 自己的接收日志。

### 三个会静默失败的坑（都实测踩过）

- **`endpoint` 结尾多一个 `/` 就是 404**，只有 exporter 的 `failed to send` 日志有痕迹。
  `endpoint` 写 `https://<host>/api/<org>`，`/v1/traces` 由 collector 拼，**不要自己再拼一遍**。
- **`stream-name` 头对三信号同时生效**。加在通用 exporter 上会让 traces 与 logs 抢同一个
  流名，而 **metrics 整批写不进去**（发送成功、OO 返回 200，但业务指标的流根本不建）。
  所以 exporter 拆成两个：只有 logs 带流名。
- **Prometheus 文本格式不接受行尾 `\r`**。抓取失败时 receiver 只打一行
  `Failed to scrape Prometheus endpoint`、**不带原因**；把
  `service.telemetry.logs.level` 调成 `debug` 才能看到
  `strconv.ParseFloat: parsing "17\r": invalid syntax`。
  任何用 Windows 工具生成的静态 `/metrics` 文件都会踩到（prom-client 输出纯 LF，不受影响）。
