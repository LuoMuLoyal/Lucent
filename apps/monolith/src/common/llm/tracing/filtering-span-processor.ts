/**
 * Span processor that drops filtered noise **before** it reaches the exporter.
 *
 * Wrapping the exporter rather than subclassing a particular processor keeps
 * the decision in one place and applies it to every sink, so a filtered span
 * never costs an OTLP round trip.
 */

import type { Context } from '@opentelemetry/api';
import type { ReadableSpan, Span } from '@opentelemetry/sdk-trace-base';
import { shouldExportSpan, type SpanForFiltering } from './span-filter.js';

/** Minimal surface of the wrapped processor we rely on. */
export interface SpanProcessorLike {
  onStart(span: Span, parentContext: Context): void;
  onEnd(span: ReadableSpan): void;
  shutdown(): Promise<void>;
  forceFlush(): Promise<void>;
}

/** Extracts the fields {@link shouldExportSpan} needs from a `ReadableSpan`. */
function toFilteringView(span: ReadableSpan): SpanForFiltering {
  // `parentSpanContext` is absent for a root span. A finished span is no longer
  // "recording", so that flag cannot be used here.
  const parent = span.parentSpanContext;
  const isRoot =
    parent === undefined ||
    (parent.traceId === '00000000000000000000000000000000' &&
      parent.spanId === '0000000000000000');

  // HTTP instrumentation puts the path on `url.path` (semconv 1.2x+); older
  // versions used `http.target`. Read both so the filter survives a semconv
  // bump.
  const attrs = span.attributes as Record<string, unknown>;
  const rawPath = attrs['url.path'] ?? attrs['http.target'];

  return {
    operationName: span.name,
    isRoot,
    urlPath: typeof rawPath === 'string' ? rawPath : undefined,
  };
}

/**
 * Wraps `inner` so filtered root spans are dropped at `onEnd`.
 *
 * `onStart` always delegates: dropping a *start* would leave any child spans it
 * created orphaned mid-trace.
 */
export class FilteringSpanProcessor implements SpanProcessorLike {
  constructor(private readonly inner: SpanProcessorLike) {}

  onStart(span: Span, parentContext: Context): void {
    this.inner.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
    if (!shouldExportSpan(toFilteringView(span))) {
      return;
    }
    this.inner.onEnd(span);
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush();
  }
}
