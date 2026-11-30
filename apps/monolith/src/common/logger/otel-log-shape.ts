/**
 * OTLP/JSON log-record 形状的 pino 输出。
 *
 * **为什么让 pino 直接吐 OTel 能认的形状，而不是让 collector 去解析 pino**：
 *
 * collector 侧要拿到一条可用日志，本来得「解 docker 封装 → 解 pino JSON → 猜哪个
 * 字段是 message / level / trace_id」。这些都是在**采集端重新推断应用已经知道的
 * 事实** —— 应用自己就清楚每条日志是什么级别、属于哪个 trace，缺的只是它没按
 * OTel 的字段名写出来。
 *
 * 改成在这里写对之后，采集侧只剩「解 docker 封装」一件事（那层是 docker 的，
 * 应用改不了），字段语义映射一行都不需要。
 *
 * 输出形态（OTLP/JSON 的 LogRecord 子集，字段名与 `opentelemetry-proto` 的
 * `LogRecord` 一致）：
 *
 * ```json
 * {
 *   "timeUnixNano": "1796032223879336000",
 *   "severityText": "INFO",
 *   "severityNumber": 9,
 *   "body": "user signed in",
 *   "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
 *   "spanId": "00f067aa0ba902b7",
 *   "attributes": { "context": "AuthService" }
 * }
 * ```
 */

/** pino 日志级别 → OTel `SeverityNumber`。 */
export const SEVERITY_NUMBER: Record<string, number> = {
  trace: 1,
  debug: 5,
  info: 9,
  warn: 13,
  error: 17,
  fatal: 21,
};

/**
 * 应用日志级别 → OTel 标准 `severityText`。
 *
 * 本仓库的 `verbose` 是 NestJS 的叫法，对应 pino 的 `trace`；两者都映射成
 * `TRACE`，因为 OTel 只有 TRACE 这一档。
 */
export const SEVERITY_TEXT: Record<string, string> = {
  trace: 'TRACE',
  verbose: 'TRACE',
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARN',
  error: 'ERROR',
  fatal: 'FATAL',
};
