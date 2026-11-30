/**
 * Decides whether a **root** span may start a trace that gets exported.
 *
 * Background: the 2026-11-30 trace audit pulled 1,000 traces from VictoriaTraces
 * and found only 20 HTTP spans — every one of them `/metrics` (the Prometheus
 * scraper) or a scanner probe (`/mcp`). Of the 3,594 spans sampled, 388 were
 * BullMQ's `moveStalledJobsToWait` and 417 were Redis `EVALSHA`: the worker
 * housekeeping loop opens a fresh root trace every 30 s per queue, so roughly
 * 14 queues × 2,880 runs/day of pure noise buried the traces that would
 * actually explain a slow request.
 *
 * Filtering here is deliberately narrow — it only applies to **root** spans
 * (`parentSpanContext` absent), so nothing inside a real request trace is ever
 * dropped. A span that happens to be part of a business request is kept
 * regardless of its operation name.
 */

/** BullMQ queue operations that are pure housekeeping, never request work. */
const BULLMQ_HOUSEKEEPING_OPERATIONS: readonly RegExp[] = [
  /^moveStalledJobsToWait\b/,
  /^moveToActive\b/,
  /^moveToFinished\b/,
  /^obliterate\b/,
  /^clean\b/,
];

/**
 * Polling operations that are only noise when they are the trace root.
 *
 * `evalsha` is the Lua script BullMQ runs for those housekeeping passes; it is
 * kept when it happens inside a real trace (e.g. a job actually processing).
 */
const POLLING_OPERATIONS: readonly RegExp[] = [/^evalsha$/, /^add\b/];

/** Scrape paths that must never become their own trace. */
const SCRAPE_PATHS: readonly RegExp[] = [/^\/metrics$/, /^\/api\/v1\/health/];

export interface SpanForFiltering {
  /** Operation name, e.g. `GET` or `moveStalledJobsToWait suggestion-...`. */
  operationName: string;
  /** True when this span has no parent (it starts a trace). */
  isRoot: boolean;
  /** URL path, when the instrumentation recorded one. */
  urlPath?: string | undefined;
}

/**
 * True when a root span should be dropped from the export.
 *
 * Non-root spans always pass: dropping them would tear a real request trace
 * apart.
 */
export function shouldDropRootSpan(span: SpanForFiltering): boolean {
  if (!span.isRoot) {
    return false;
  }

  const { operationName, urlPath } = span;

  // Prometheus scrapes and probe traffic are one-line observations; drawing a
  // trace for each one costs export bandwidth and buries real traffic.
  if (urlPath !== undefined && SCRAPE_PATHS.some((p) => p.test(urlPath))) {
    return true;
  }

  if (BULLMQ_HOUSEKEEPING_OPERATIONS.some((p) => p.test(operationName))) {
    return true;
  }

  return POLLING_OPERATIONS.some((p) => p.test(operationName));
}

/**
 * Span-exporter-facing predicate: drop the span when it is a filtered root.
 *
 * Kept separate from {@link shouldDropRootSpan} so the decision logic stays
 * directly unit-testable without constructing OTel `ReadableSpan` objects.
 */
export function shouldExportSpan(span: SpanForFiltering): boolean {
  return !shouldDropRootSpan(span);
}
