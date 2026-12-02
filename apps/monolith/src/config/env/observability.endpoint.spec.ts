import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OTLP_TRACES_BASE,
  resolveTracesEndpoint,
} from './observability.endpoint.js';

describe('resolveTracesEndpoint', () => {
  it('falls back to the local collector when unset or empty', () => {
    expect(resolveTracesEndpoint(undefined)).toBe(
      `${DEFAULT_OTLP_TRACES_BASE}/v1/traces`,
    );
    expect(resolveTracesEndpoint('')).toBe(
      `${DEFAULT_OTLP_TRACES_BASE}/v1/traces`,
    );
    expect(resolveTracesEndpoint('   ')).toBe(
      `${DEFAULT_OTLP_TRACES_BASE}/v1/traces`,
    );
  });

  it('appends the standard path to a base address', () => {
    // The target shape: the app only knows the local collector.
    expect(resolveTracesEndpoint('http://127.0.0.1:4318')).toBe(
      'http://127.0.0.1:4318/v1/traces',
    );
    expect(resolveTracesEndpoint('http://host.docker.internal:4318')).toBe(
      'http://host.docker.internal:4318/v1/traces',
    );
  });

  it('does not double the separator when the base address has a trailing slash', () => {
    // `http://host:4318/` + `/v1/traces` would produce `//v1/traces`, which most
    // servers treat as a different (missing) route.
    expect(resolveTracesEndpoint('http://host:4318/')).toBe(
      'http://host:4318/v1/traces',
    );
    expect(resolveTracesEndpoint('http://host:4318///')).toBe(
      'http://host:4318/v1/traces',
    );
  });

  it('passes a full non-standard path through untouched', () => {
    // Migration-period escape hatch: VictoriaTraces does not accept the
    // standard suffix, so a complete URL must be used as-is.
    const victoria = 'http://monitoring:10428/insert/opentelemetry/v1/traces';
    expect(resolveTracesEndpoint(victoria)).toBe(victoria);
  });

  it('trims surrounding whitespace', () => {
    expect(resolveTracesEndpoint('  http://host:4318  ')).toBe(
      'http://host:4318/v1/traces',
    );
  });
});
