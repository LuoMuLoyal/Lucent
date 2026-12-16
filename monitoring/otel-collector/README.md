# OTel Collector — 单一遥测接缝

主站上的一层 OTLP 接收器。应用只往这里推，**后端由 `OBSERVABILITY_SINK` 决定**。

```
apps/monolith ──OTLP/HTTP──▶ otel-collector ──▶ exporters/<sink>.yaml
                                 ├ openobserve（默认）
                                 ├ signoz
                                 └ grafana（可配 compose.monitoring.lgtm）
```

## 为什么要有它

没有这层时，每换一个后端都要改应用环境变量并重启业务进程。有了它：

| 动作                       | 改动范围                                                       |
| -------------------------- | -------------------------------------------------------------- |
| 切换 sink                  | `.env` 的 `OBSERVABILITY_SINK` + endpoint，重建 collector 容器 |
| 改采样 / 改批大小 / 加属性 | `processors.yaml` + SIGHUP                                     |
| 应用侧                     | **永远**只填本机 collector 基址                                |

## Sink 一览

| `OBSERVABILITY_SINK`  | exporters 文件               | 必填 env             | UI / 后端栈                                     |
| --------------------- | ---------------------------- | -------------------- | ----------------------------------------------- |
| `openobserve`（默认） | `exporters/openobserve.yaml` | `OTEL_OPENOBSERVE_*` | 自建 OpenObserve                                |
| `signoz`              | `exporters/signoz.yaml`      | `OTEL_SINK_ENDPOINT` | 自建 SigNoz 或 Cloud（本仓不附完整拓扑）        |
| `grafana`             | `exporters/grafana.yaml`     | `OTEL_SINK_ENDPOINT` | `compose.monitoring.lgtm.yaml` 或 Grafana Cloud |

现网 Victoria UI 栈仍用 `compose.monitoring.yaml`（与 sink 选择独立）。

`config.yaml` 的 pipeline 固定引用 `otlphttp/primary` 与 `otlphttp/primary_logs`；
各 sink 文件提供同名 exporter，换文件即换后端。

## 起停

服务定义在 `compose/main/otel-collector.yaml`（由仓库根的 `compose.yaml` 经
`include` 引入）：

```bash
# 在仓库根执行
docker compose --profile observability up -d otel-collector
curl -fsS http://127.0.0.1:13133/        # {"status":"Server available"}
```

换 sink 后必须**重建** collector（volume 源路径含 `${OBSERVABILITY_SINK}`）：

```bash
docker compose --profile observability up -d --force-recreate otel-collector
```

## 热加载（改同一 sink 内配置不用重启）

```bash
# 1. 先校验，再 reload —— 语法错误时 reload 会被拒绝，旧配置继续生效（不会停机）
docker compose exec otel-collector \
  otelcol-contrib validate --config=/etc/otelcol/conf/config.yaml

# 2. 重载
docker compose kill -s SIGHUP otel-collector
```

⚠️ `docker compose restart otel-collector` 会**中断接收**。业务侧不会报错（SDK
有队列与重试），但重启窗口内的 span 有一部分永远到不了后端。能用 SIGHUP 就用 SIGHUP。

## 排错顺序（数据没到后端时，从这头往那头查）

1. **应用侧**：`OTEL_ENABLED` 不是 `false`，`OTEL_EXPORTER_OTLP_ENDPOINT` 指向
   `http://127.0.0.1:4318`（或容器网络内的 collector 地址）。
2. **Collector 接收**：`http://127.0.0.1:8888/metrics` 里的
   `otelcol_receiver_accepted_spans` 在涨。不涨 = 应用没发出来，或地址拼错。
3. **Collector 导出**：`otelcol_exporter_sent_spans` 涨而
   `otelcol_exporter_send_failed_spans` 不动 = 已成功推给后端。
   失败在涨 = 后端不可达、路径错或凭据错。
4. **后端侧**：再查后端自己的接收日志。

### OpenObserve 特有的三个误判

- **`Streams` 里新流的 `doc_num=0` 不代表没收到。** 数据先进 WAL，轮转成 Parquet 后
  才可搜索。判据是 OO 的 access log 有没有
  `POST /api/<org>/v1/traces 200`，以及上一步的 `otelcol_exporter_sent_spans`。
- **`endpoint` 结尾多一个 `/` 就是 404**，只有 exporter 的 `failed to send` 日志有痕迹。
- **org 段只写在 `endpoint` 里**（`/api/<org>`），`/v1/traces` 由 Collector 拼。两边
  都拼就是 `/v1/traces/v1/traces`，静默收不到。

## 已知边界

- **单实例**。应用也是单实例（`WORKER_MODE=api` + `worker` 同机），足够。
  应用扩到多实例、或需要集中做尾部采样时，再按"本机 agent → gateway"分层，
  并且 gateway 前必须用 `loadbalancing` exporter，否则同一 trace 的 span 会
  分散到不同 gateway、谁也拼不完整。
- **无鉴权**。OTLP 入口只绑 `127.0.0.1`。要跨机接收（如前端 RUM 直推）时，
  必须先加反向代理做鉴权与 TLS，再改绑地址。
- **SigNoz 完整拓扑不在本仓**；只提供 collector 出口模板。Grafana lite 用
  `compose.monitoring.lgtm.yaml`。
