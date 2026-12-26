import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgresExtensionProbeService } from './postgres-extension.probe.js';
import type { PrismaService } from './prisma.service.js';

describe('PostgresExtensionProbeService', () => {
  const query = vi.fn();
  let service: PostgresExtensionProbeService;

  beforeEach(() => {
    query.mockReset();
    const chain = {
      returnsRow: () => chain,
      build: () => ({}),
    };
    service = new PostgresExtensionProbeService({
      db: {
        raw: { sql: vi.fn(() => chain) },
        query,
      },
    } as unknown as PrismaService);
  });

  it('reports which of vector / pg_trgm / zhparser are installed', async () => {
    query.mockResolvedValueOnce([
      { extname: 'vector' },
      { extname: 'pg_trgm' },
    ]);

    const result = await service.probe();

    expect(result.ok).toBe(true);
    expect(result.extensions).toEqual({
      vector: true,
      pg_trgm: true,
      zhparser: false,
    });
    expect(result.errorMessage).toBeNull();
  });

  it('caches the probe until force refresh', async () => {
    query.mockResolvedValue([{ extname: 'vector' }]);

    await service.probe();
    await service.probe();
    expect(query).toHaveBeenCalledTimes(1);

    await service.probe({ force: true });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('returns ok=false when the catalog query fails', async () => {
    query.mockRejectedValueOnce(new Error('connection refused'));

    const result = await service.probe();

    expect(result.ok).toBe(false);
    expect(result.extensions.vector).toBe(false);
    expect(result.errorMessage).toMatch(/connection refused/);
  });
});
