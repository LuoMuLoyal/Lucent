/**
 * OTLP/HTTP 端点解析。
 *
 * **为什么要单独一个函数**：OTLP 有两套写法，混用会产生一类最难排查的故障 ——
 * 请求发出去了、后端返回 404、SDK 只打一行 `failed to send`，业务侧毫无感知。
 *
 * - **基地址**（标准写法）：`http://collector:4318`，由 exporter 自己拼 `/v1/traces`
 *   （OTLP HTTP 规范，见 `@opentelemetry/exporter-trace-otlp-http` 的
 *   `getDefaultUrl`）。
 * - **完整 URL**（非标准后端的唯一可行写法）：VictoriaTraces 的
 *   `/insert/opentelemetry/v1/traces` 这类路径不吃标准拼接，只能整条给出。
 *
 * 本仓库的**目标形态是前者**：应用只认本机 Collector 的基地址，非标准路径被隔离在
 * Collector 的 `traces_endpoint` 里。但增量迁移期间 `.env` 里可能还留着旧的完整
 * URL，所以这里两者都接受 —— 已是 `/v1/traces` 结尾就原样使用，否则按基地址拼接。
 */

/** OTLP/HTTP traces 的标准路径后缀。 */
const TRACES_PATH_SUFFIX = '/v1/traces';

/** 未配置任何端点时的回落值（本地 Collector / Jaeger all-in-one）。 */
export const DEFAULT_OTLP_TRACES_BASE = 'http://127.0.0.1:4318';

/**
 * 把 `OTEL_EXPORTER_OTLP_ENDPOINT` 归一成 `OTLPTraceExporter` 能直接吃的 URL。
 *
 * - 空 / 未设置 → `DEFAULT_OTLP_TRACES_BASE + /v1/traces`；
 * - 以 `/v1/traces` 结尾（含旧的 VictoriaTraces 完整路径）→ 原样返回；
 * - 其它（基地址）→ 去掉结尾斜杠后拼 `/v1/traces`。
 *
 * 去结尾斜杠是必须的：`http://host:4318/` 直接拼会得到
 * `http://host:4318//v1/traces`，多数服务把它当成不同路径处理。
 */
export function resolveTracesEndpoint(rawEndpoint: string | undefined): string {
  const trimmed = rawEndpoint?.trim() ?? '';
  if (trimmed.length === 0) {
    return `${DEFAULT_OTLP_TRACES_BASE}${TRACES_PATH_SUFFIX}`;
  }
  const withoutTrailingSlash = trimmed.replace(/\/+$/, '');
  if (withoutTrailingSlash.endsWith(TRACES_PATH_SUFFIX)) {
    return withoutTrailingSlash;
  }
  return `${withoutTrailingSlash}${TRACES_PATH_SUFFIX}`;
}
