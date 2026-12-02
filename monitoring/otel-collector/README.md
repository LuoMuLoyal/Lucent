# OTel Collector — 单一遥测接缝

主站上的一层 OTLP 接收器。应用只往这里推，**后端是谁由这里决定**。

```
apps/monolith ──OTLP/HTTP──▶ otel-collector ──▶ VictoriaTraces（当前）
                                  └────────────▶ OpenObserve（Phase 1，加一个 exporter）
```

## 为什么要有它

没有这层时，每换一个后端都要改应用的环境变量并重启业务进程，而且每个非标准后端
（VictoriaTraces 的 `/insert/opentelemetry/v1/traces`）都会把非标准路径写进应用配置。
有了它：

| 动作                       | 改动范围                                   |
| -------------------------- | ------------------------------------------ |
| 加后端 / 双发 / 切换       | `config.yaml` 的 `exporters` 列表 + 热加载 |
| 回滚后端                   | 同上，秒级                                 |
| 改采样 / 改批大小 / 加属性 | 同上                                       |
| 应用侧                     | **永远**只填 `http://127.0.0.1:4318`       |

## 起停

服务定义在 `compose/main/otel-collector.yaml`（由仓库根的 `compose.yaml` 经
`include` 引入，与其他主站组件同一份编排，不另起一套 compose）：

```bash
# 在仓库根执行
docker compose up -d otel-collector
curl -fsS http://127.0.0.1:13133/        # {"status":"Server available"}
```

## 热加载（改配置不用重启）

```bash
# 1. 先校验，再 reload —— 语法错误时 reload 会被拒绝，旧配置继续生效（不会停机）
docker compose exec otel-collector \
  otelcol-contrib validate --config=/etc/otelcol/config.yaml

# 2. 重载
docker compose kill -s SIGHUP otel-collector
```

⚠️ `docker compose restart otel-collector` 会**中断接收**。业务侧不会报错（exporter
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

每一步都有独立的计数器是刻意设计的结果 —— 否则"数据没了"这件事无从归因。

### OpenObserve 特有的三个误判

- **`Streams` 里新流的 `doc_num=0` 不代表没收到。** 数据先进 WAL，轮转成 Parquet 后
  才可搜索。判据是 OO 的 access log 有没有
  `POST /api/<org>/v1/traces 200`，以及上一步的 `otelcol_exporter_sent_spans`。
- **`endpoint` 结尾多一个 `/` 就是 404**，只有 exporter 的 `failed to send` 日志有痕迹。
- **org 段只写在 `endpoint` 里**（`/api/<org>`），`/v1/traces` 由 Collector 拼。两边
  都拼就是 `/v1/traces/v1/traces`，静默收不到。

### VictoriaTraces 兼容出口为什么是注释状态

`otlphttp` exporter **即使不接入任何 pipeline，只要被加载就会校验端点**，空串直接让
collector 起不来（`at least one endpoint must be specified`）。这与"未配置就静默不发"
的直觉相反，所以 Victoria 出口在 `config.yaml` 里是**显式开关**：要用时取消注释、
确保 `OTEL_VICTORIA_TRACES_ENDPOINT` 非空、再加进 `pipelines.traces.exporters`。

## 已知边界

- **单实例**。应用也是单实例（`WORKER_MODE=api` + `worker` 同机），足够。
  应用扩到多实例、或需要集中做尾部采样时，再按"本机 agent → gateway"分层，
  并且 gateway 前必须用 `loadbalancing` exporter，否则同一 trace 的 span 会
  分散到不同 gateway、谁也拼不完整。
- **无鉴权**。OTLP 入口只绑 `127.0.0.1`。要跨机接收（如前端 RUM 直推）时，
  必须先加反向代理做鉴权与 TLS，再改绑地址。
- **日志 pipeline 尚未启用**。应用仍由 pino 直推 `VICTORIALOGS_URL`；
  改由 Collector 采集要同时改两侧，见 `config.yaml` 里的注释。
