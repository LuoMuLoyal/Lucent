/**
 * URL paths that should not be recorded as HTTP metrics.
 *
 * Only `/metrics` is excluded: scraping the exposition endpoint as an
 * *observed request* is self-referential and adds nothing the scrape's own
 * success/failure doesn't already show.
 *
 * Health probes are deliberately **not** in this list. They used to be, and the
 * cost showed up on 2026-11-28: `429 GET /api/v1/health` was served 27,806
 * times, yet `http_requests_total{route="/api/v1/health"}` had zero samples —
 * the single signal that "the probe is being rate limited" was missing from
 * the exact dashboard built to show it. Probes now go to their own
 * low-cardinality series instead (see `healthProbeEndpoint`).
 */
const SKIP_PATH_PATTERNS = [/^\/metrics$/];

/** Known health probe endpoints, used as the `endpoint` label value. */
export type HealthProbeEndpoint = 'live' | 'ready' | 'deep';

/**
 * Classifies a URL as a health probe endpoint, or returns `null` for anything
 * else.
 *
 * Splitting probes out of the general HTTP series keeps label cardinality
 * bounded while still making probe outcomes observable: probes are recorded as
 * `health_probe_total{endpoint,status}` rather than being dropped.
 */
export function healthProbeEndpoint(url: string): HealthProbeEndpoint | null {
  const path = url.split('?')[0] ?? '';
  if (!path.startsWith('/api/v1/health')) {
    return null;
  }
  for (const endpoint of ['live', 'ready', 'deep'] as const) {
    if (path === `/api/v1/health/${endpoint}`) {
      return endpoint;
    }
  }
  // An unrecognised `/api/v1/health*` path is still probe traffic (e.g. the
  // retired bare `/api/v1/health`): bucket it so it cannot silently vanish.
  return 'live';
}

/**
 * Normalises a URL path by replacing UUIDs and numeric ID segments with `:id`
 * to prevent unbounded label cardinality in Prometheus.
 */
export function normalizeRoute(url: string): string {
  const path = url.split('?')[0] ?? '';
  return path
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      ':id',
    )
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

export function shouldSkip(url: string): boolean {
  return SKIP_PATH_PATTERNS.some((pattern) => pattern.test(url));
}
