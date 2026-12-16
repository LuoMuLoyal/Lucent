import { describe, expect, it } from 'vitest';
import { buildPostgresExtensionsStatus } from './postgres-extension.status.js';
import type { PostgresExtensionProbeResult } from './postgres-extension.probe.js';

function probe(
  extensions: PostgresExtensionProbeResult['extensions'],
  ok = true,
): PostgresExtensionProbeResult {
  return { ok, extensions, errorMessage: ok ? null : 'boom' };
}

describe('buildPostgresExtensionsStatus', () => {
  it('blocks when pg_trgm is missing', () => {
    const status = buildPostgresExtensionsStatus(
      probe({ vector: true, pg_trgm: false, zhparser: false }),
      'pgvector',
    );
    expect(status.status).toBe('blocked');
    expect(status.operatorMessage).toMatch(/pg_trgm/i);
  });

  it('degrades when vector is missing under pgvector provider', () => {
    const status = buildPostgresExtensionsStatus(
      probe({ vector: false, pg_trgm: true, zhparser: true }),
      'pgvector',
    );
    expect(status.status).toBe('degraded');
    expect(status.userMessage).toMatch(/passage search/i);
  });

  it('does not require vector when using an external provider', () => {
    const status = buildPostgresExtensionsStatus(
      probe({ vector: false, pg_trgm: true, zhparser: true }),
      'qdrant',
    );
    expect(status.status).toBe('active');
  });

  it('treats zhparser-only gap as soft degrade', () => {
    const status = buildPostgresExtensionsStatus(
      probe({ vector: true, pg_trgm: true, zhparser: false }),
      'pgvector',
    );
    expect(status.status).toBe('degraded');
    expect(status.operatorMessage).toMatch(/zhparser/i);
    expect(status.userMessage).toBeNull();
  });

  it('blocks when the probe itself fails', () => {
    const status = buildPostgresExtensionsStatus(
      probe({ vector: false, pg_trgm: false, zhparser: false }, false),
      'pgvector',
    );
    expect(status.status).toBe('blocked');
  });
});
