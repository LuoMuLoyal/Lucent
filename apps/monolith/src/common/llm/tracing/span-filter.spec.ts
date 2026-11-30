import {
  shouldDropRootSpan,
  shouldExportSpan,
  type SpanForFiltering,
} from './span-filter.js';

/** Convenience builder for the filter's input shape. */
function span(
  operationName: string,
  options: { isRoot?: boolean; urlPath?: string } = {},
): SpanForFiltering {
  return {
    operationName,
    isRoot: options.isRoot ?? true,
    urlPath: options.urlPath,
  };
}

describe('shouldDropRootSpan', () => {
  // ── Root-span noise ─────────────────────────────────────────────────────
  //
  // 2026-11-30 audit: 1,000 traces contained 20 HTTP spans (all `/metrics` or
  // scanner probes) and 388 `moveStalledJobsToWait` spans. These cases pin the
  // shapes that drowned the business traces.

  it('drops BullMQ stalled-job housekeeping roots', () => {
    expect(
      shouldDropRootSpan(
        span('moveStalledJobsToWait suggestion-copy-generation'),
      ),
    ).toBe(true);
    expect(
      shouldDropRootSpan(
        span('moveStalledJobsToWait lucent-reminder-dispatch'),
      ),
    ).toBe(true);
  });

  it('drops other BullMQ housekeeping roots', () => {
    expect(shouldDropRootSpan(span('moveToActive analysis'))).toBe(true);
    expect(shouldDropRootSpan(span('moveToFinished export'))).toBe(true);
    expect(shouldDropRootSpan(span('clean lucent-cron'))).toBe(true);
    expect(shouldDropRootSpan(span('obliterate export'))).toBe(true);
  });

  it('drops bare polling operations when they are the root', () => {
    expect(shouldDropRootSpan(span('evalsha'))).toBe(true);
    expect(shouldDropRootSpan(span('add lucent-cron.weekly-insight'))).toBe(
      true,
    );
  });

  it('drops /metrics scrape roots', () => {
    expect(shouldDropRootSpan(span('GET', { urlPath: '/metrics' }))).toBe(true);
  });

  it('drops health probe roots', () => {
    expect(
      shouldDropRootSpan(span('GET', { urlPath: '/api/v1/health/ready' })),
    ).toBe(true);
    expect(
      shouldDropRootSpan(span('GET', { urlPath: '/api/v1/health/live' })),
    ).toBe(true);
  });

  // ── What must survive ───────────────────────────────────────────────────

  it('keeps business HTTP request roots', () => {
    expect(
      shouldDropRootSpan(span('GET', { urlPath: '/api/v1/medicines' })),
    ).toBe(false);
    expect(
      shouldDropRootSpan(span('POST', { urlPath: '/api/v1/user/record' })),
    ).toBe(false);
    expect(
      shouldDropRootSpan(
        span('POST', { urlPath: '/api/v1/user/assistant/messages/stream' }),
      ),
    ).toBe(false);
  });

  it('keeps /health-events, which is a business resource not a probe', () => {
    expect(
      shouldDropRootSpan(
        span('GET', { urlPath: '/api/v1/user/health-events' }),
      ),
    ).toBe(false);
  });

  it('never drops a non-root span, even a noisy one', () => {
    // Inside a real trace, these are legitimate work performed by a request.
    expect(
      shouldDropRootSpan(
        span('evalsha', { isRoot: false, urlPath: '/api/v1/medicines' }),
      ),
    ).toBe(false);
    expect(shouldDropRootSpan(span('evalsha', { isRoot: false }))).toBe(false);
    expect(
      shouldDropRootSpan(span('add export.generate', { isRoot: false })),
    ).toBe(false);
  });

  it('keeps DB and HTTP client roots that are not scrape traffic', () => {
    expect(shouldDropRootSpan(span('prisma:client:db_query'))).toBe(false);
    expect(shouldDropRootSpan(span('pg.query:SELECT lucent'))).toBe(false);
  });
});

describe('shouldExportSpan', () => {
  it('is the inverse of the drop decision', () => {
    expect(shouldExportSpan(span('moveStalledJobsToWait analysis'))).toBe(
      false,
    );
    expect(
      shouldExportSpan(span('GET', { urlPath: '/api/v1/medicines' })),
    ).toBe(true);
  });
});
