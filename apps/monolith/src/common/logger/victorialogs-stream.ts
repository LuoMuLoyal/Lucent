/**
 * Pino destination stream that ships log lines to VictoriaLogs.
 *
 * VictoriaLogs is fed newline-delimited JSON at `/insert/jsonline`. Entries are
 * buffered and flushed on either `batchCount` or `batchIntervalMs`, whichever
 * comes first — one HTTP request per log line would be absurd under load.
 *
 * Fire-and-forget: an ingest failure must never block or throw into the
 * application. Failures surface through `onWarn` so they still reach the
 * application logger instead of being silently swallowed (ADR-0012).
 */

import { request, type RequestOptions } from 'node:http';
import { Writable } from 'node:stream';
import { URL } from 'node:url';

/** Flush once this many entries are buffered, even if the interval has not elapsed. */
const DEFAULT_BATCH_COUNT = 100;
/** Flush interval for low-volume periods (ms). */
const DEFAULT_FLUSH_INTERVAL_MS = 5_000;
/** Per-request timeout for the ingest POST (ms). */
const DEFAULT_TIMEOUT_MS = 10_000;
/** First non-2xx status that means VictoriaLogs rejected the batch. */
const HTTP_BAD_REQUEST = 400;
/**
 * Attempts per batch before giving up (first try + 2 retries).
 *
 * Bounded on purpose: an unreachable VictoriaLogs must not turn a log write
 * into an unbounded backlog. Two retries ride out a restart or a slow flush;
 * beyond that the batch is counted as dropped so the gap in the log is at
 * least attributable.
 */
const MAX_FLUSH_ATTEMPTS = 3;
/** Backoff before retry N (ms). Index 0 is the wait before the 2nd attempt. */
const RETRY_BACKOFF_MS = [250, 1_000];
/**
 * Hard cap on buffered lines.
 *
 * Under a sustained outage the buffer would otherwise grow without limit and
 * the log pipeline would become a memory leak — trading availability for
 * observability, which is the wrong direction. Oldest lines are dropped first
 * and counted.
 */
const DEFAULT_MAX_BUFFERED_LINES = 10_000;

export interface VictoriaLogsStreamOptions {
  /** Full ingest URL, e.g. `http://victorialogs:9428/insert/jsonline`. */
  url: string;
  /** Max buffered entries before a forced flush. Default: 100. */
  batchCount?: number;
  /** Auto-flush interval in ms. Default: 5000. */
  batchIntervalMs?: number;
  /** Per-request timeout in ms. Default: 10000. */
  timeoutMs?: number;
  /** Receives ingest failures. Defaults to a no-op. */
  onWarn?: (message: string) => void;
  /** Max buffered lines before the oldest are dropped. Default: 10000. */
  maxBufferedLines?: number;
  /**
   * Reports cumulative loss to the metrics registry.
   *
   * Log loss must be *countable*: it happens precisely when the process is in
   * trouble, so the resulting gap would otherwise read as "nothing went wrong".
   * Called on every drop with the running totals rather than as a delta, so the
   * consumer can expose them as Prometheus counters (which the client library
   * itself expects to be monotonic).
   */
  onDrop?: (droppedLines: number, failedFlushes: number) => void;
}

/**
 * Rewrites one pino JSON line into what VictoriaLogs expects.
 *
 * pino 现在输出 **OTLP/JSON 的 LogRecord 字段名**（`body` / `severityText` /
 * `timeUnixNano` / `traceId` / `spanId`），而 VictoriaLogs 与既有查询用的是
 * `message` / `level` / `timestamp` / `trace_id` / `span_id`。这层负责两者之间的
 * 翻译 —— 它是 Victoria 兼容路径上**唯一**的耦合点，集中在这里才能保证
 * "OO 出问题时改一个环境变量就切回 Victoria，且查询不用重写"。
 *
 * 两个字段是 VictoriaLogs 的硬要求：
 * - `_msg` — 消息正文。缺失时 VictoriaLogs 会把每条都归到
 *   `missing _msg field` 占位符下、坍缩成一坨空流。**复制而不是改名**，
 *   原始字段留着，同一行对其他消费者仍可读。
 * - `_time` — 事件时间。缺失时按到达时间索引，晚 5 秒刷出的批次就落在 5 秒后。
 *   `timeUnixNano` 是纳秒字符串（已超出 JS number 精度），必须转成 RFC3339。
 *
 * 兼容映射（新名 → 旧名，旧名已存在时不覆盖）：
 * `body`→`_msg`、`timeUnixNano`→`_time`、`severityText`→`level`、
 * `traceId`→`trace_id`、`spanId`→`span_id`。
 * 这样 Victoria 侧按旧名写的查询与看板**一行都不用改**。
 *
 * Caller-supplied `_msg` / `_time` always win.
 */
export function toVictoriaLogsLine(
  line: string,
  fallbackTimestamp: () => string,
): string {
  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(line) as Record<string, unknown>;
    // eslint-disable-next-line error-handling/no-silent-catch -- the fallback below IS the handling: the raw line is shipped instead of being discarded
  } catch {
    // Not JSON (should not happen — pino emits NDJSON). Better to forward the
    // raw text than to drop the entry.
    return JSON.stringify({ _msg: line, _time: fallbackTimestamp() });
  }

  // ── 新名 → 旧名（旧名优先，不覆盖已有值）──────────────────────────
  const body = typeof entry['body'] === 'string' ? entry['body'] : undefined;
  if (body !== undefined && entry['message'] === undefined) {
    entry['message'] = body;
  }
  if (
    typeof entry['severityText'] === 'string' &&
    entry['level'] === undefined
  ) {
    entry['level'] = entry['severityText'];
  }
  if (typeof entry['traceId'] === 'string' && entry['trace_id'] === undefined) {
    entry['trace_id'] = entry['traceId'];
  }
  if (typeof entry['spanId'] === 'string' && entry['span_id'] === undefined) {
    entry['span_id'] = entry['spanId'];
  }

  if (entry['_msg'] === undefined) {
    entry['_msg'] =
      typeof entry['message'] === 'string' ? entry['message'] : '';
  }
  if (entry['_time'] === undefined) {
    entry['_time'] = resolveEventTime(entry, fallbackTimestamp);
  }

  return JSON.stringify(entry);
}

/**
 * 解析事件时间，返回 VictoriaLogs 的 `_time`。
 *
 * 优先 `timestamp`（旧的 ISO 字符串），其次把 `timeUnixNano` 转成 RFC3339。
 * 两者都没有时用注入的 fallback（调用时刻），避免整批按到达时间索引。
 */
function resolveEventTime(
  entry: Record<string, unknown>,
  fallbackTimestamp: () => string,
): string {
  if (typeof entry['timestamp'] === 'string') {
    return entry['timestamp'];
  }
  if (typeof entry['timeUnixNano'] === 'string') {
    try {
      const millis = Number(BigInt(entry['timeUnixNano']) / 1_000_000n);
      return new Date(millis).toISOString();
      // eslint-disable-next-line error-handling/no-silent-catch -- a malformed nanosecond string must not drop the entry; the fallback timestamp below keeps it indexed
    } catch {
      return fallbackTimestamp();
    }
  }
  return fallbackTimestamp();
}

export class VictoriaLogsStream extends Writable {
  private readonly endpoint: URL;
  private readonly maxBatch: number;
  private readonly flushInterval: number;
  private readonly timeoutMs: number;
  private readonly onWarn: (message: string) => void;
  private readonly maxBuffered: number;
  private readonly onDrop: (
    droppedLines: number,
    failedFlushes: number,
  ) => void;
  private buffer: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Lines dropped because VictoriaLogs stayed unreachable past the retry budget
   * or the buffer cap. Exposed so the loss is *countable* instead of silent.
   */
  private droppedLines = 0;
  /** Completed flush attempts that failed (after retries). */
  private failedFlushes = 0;

  constructor(opts: VictoriaLogsStreamOptions) {
    super({ decodeStrings: false });
    this.endpoint = new URL(opts.url);
    this.maxBatch = opts.batchCount ?? DEFAULT_BATCH_COUNT;
    this.flushInterval = opts.batchIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.onWarn = opts.onWarn ?? (() => {});
    this.maxBuffered = opts.maxBufferedLines ?? DEFAULT_MAX_BUFFERED_LINES;
    this.onDrop = opts.onDrop ?? (() => {});
  }

  /** Lines discarded since start-up (retry budget exhausted or buffer full). */
  get droppedLineCount(): number {
    return this.droppedLines;
  }

  /** Flush attempts that failed after exhausting retries. */
  get failedFlushCount(): number {
    return this.failedFlushes;
  }

  override _write(
    chunk: string | Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    for (const line of text.split('\n')) {
      if (line.length === 0) continue;
      this.buffer.push(
        toVictoriaLogsLine(line, () => new Date().toISOString()),
      );
    }

    // Bound the buffer: a sustained VictoriaLogs outage must not turn the log
    // pipeline into a memory leak. Oldest lines go first (they are the least
    // likely to still be useful) and every dropped line is counted.
    if (this.buffer.length > this.maxBuffered) {
      const overflow = this.buffer.length - this.maxBuffered;
      this.buffer.splice(0, overflow);
      this.droppedLines += overflow;
      this.onWarn(
        `VictoriaLogs buffer exceeded ${String(this.maxBuffered)} lines; dropped ${String(overflow)} oldest line(s)`,
      );
      this.onDrop(this.droppedLines, this.failedFlushes);
    }

    if (this.buffer.length >= this.maxBatch) {
      this.flush();
    } else if (this.timer === null) {
      // A plain interval: the previous implementation armed this timer only on
      // a write and `unref()`-ed it, so a quiet process could hold a batch
      // indefinitely. Log volume in production was ~900 lines/day, which made
      // that the common case rather than an edge case.
      this.timer = setTimeout(() => {
        this.flush();
      }, this.flushInterval);
      // Never keep the process alive just to ship logs.
      this.timer.unref();
    }

    callback();
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.flush();
    callback();
  }

  /** Flush the current buffer. Best-effort: failures are reported, not thrown. */
  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.buffer.length === 0) return;

    const batch = this.buffer;
    this.buffer = [];
    this.send(batch);
  }

  /**
   * POSTs one batch, retrying a bounded number of times.
   *
   * The batch used to be dropped the moment the request errored, which meant
   * logs vanished exactly when the app was in trouble. Now a failed batch is
   * retried with backoff; only after the budget is exhausted are its lines
   * counted as dropped, so the resulting gap in the log is attributable rather
   * than invisible.
   */
  private send(batch: string[], attempt = 1): void {
    const body = `${batch.join('\n')}\n`;

    const options: RequestOptions = {
      method: 'POST',
      hostname: this.endpoint.hostname,
      port: this.endpoint.port,
      path: this.endpoint.pathname + this.endpoint.search,
      headers: {
        'Content-Type': 'application/x-ndjson',
        'Content-Length': Buffer.byteLength(body).toString(),
      },
      timeout: this.timeoutMs,
    };

    let settled = false;
    const retryOrDrop = (reason: string): void => {
      if (settled) return;
      settled = true;
      if (attempt < MAX_FLUSH_ATTEMPTS) {
        const wait = RETRY_BACKOFF_MS[attempt - 1] ?? 1_000;
        this.onWarn(
          `VictoriaLogs ingest failed (attempt ${String(attempt)}/${String(MAX_FLUSH_ATTEMPTS)}), retrying in ${String(wait)}ms: ${reason}`,
        );
        const retryTimer = setTimeout(() => {
          this.send(batch, attempt + 1);
        }, wait);
        retryTimer.unref();
        return;
      }
      this.failedFlushes += 1;
      this.droppedLines += batch.length;
      this.onWarn(
        `VictoriaLogs ingest dropped ${String(batch.length)} log lines after ${String(MAX_FLUSH_ATTEMPTS)} attempts: ${reason}`,
      );
      this.onDrop(this.droppedLines, this.failedFlushes);
    };

    const req = request(options, (res) => {
      // Drain the response so the socket is released.
      res.resume();
      if (res.statusCode && res.statusCode >= HTTP_BAD_REQUEST) {
        retryOrDrop(`returned ${String(res.statusCode)}`);
        return;
      }
      settled = true;
    });

    req.on('error', (err: Error) => {
      retryOrDrop(err.message);
    });
    req.on('timeout', () => {
      req.destroy(new Error('VictoriaLogs ingest timed out'));
    });

    req.end(body);
  }
}
