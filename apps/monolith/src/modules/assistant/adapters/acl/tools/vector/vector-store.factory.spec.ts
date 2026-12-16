import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EnvKey } from '../../../../../../config/env/env-keys.enum.js';
import type { PostgresExtensionProbeService } from '../../../../../../prisma/index.js';
import { VectorStoreFactory } from './vector-store.factory.js';

const { createLucentVectorStore } = vi.hoisted(() => ({
  createLucentVectorStore: vi.fn(),
}));

vi.mock('./vector-store.create.js', () => ({
  createLucentVectorStore,
}));

describe('VectorStoreFactory', () => {
  function createFactory(options: {
    vectorProvider?: string;
    hasEmbeddings?: boolean;
    extensions?: { vector: boolean; pg_trgm: boolean; zhparser: boolean };
  }): VectorStoreFactory {
    const values: Record<string, string | undefined> = {
      [EnvKey.DATABASE_URL]: 'postgresql://localhost/db',
      [EnvKey.VECTOR_PROVIDER]: options.vectorProvider ?? 'pgvector',
    };
    const mockConfig = {
      get: vi.fn((key: string) => values[key]),
    } as unknown as ConfigService;

    const mockLlmRuntime = {
      createEmbeddingModel: vi.fn(() =>
        options.hasEmbeddings === false ? null : ({ embed: true } as never),
      ),
      embeddingDimension: 8,
    } as unknown as VectorStoreFactory['llmRuntime'];

    const probe =
      options.extensions == null
        ? undefined
        : ({
            probe: vi.fn().mockResolvedValue({
              ok: true,
              extensions: options.extensions,
              errorMessage: null,
            }),
          } as unknown as PostgresExtensionProbeService);

    return new VectorStoreFactory(mockConfig, mockLlmRuntime, probe);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    createLucentVectorStore.mockResolvedValue({
      provider: 'pgvector',
      store: { similaritySearchWithScore: vi.fn(), addDocuments: vi.fn() },
      clear: vi.fn(),
      dispose: vi.fn(),
    });
  });

  it('returns null when VECTOR_PROVIDER=none without calling create', async () => {
    const factory = createFactory({ vectorProvider: 'none' });
    expect(await factory.getStore('test_table')).toBeNull();
    expect(createLucentVectorStore).not.toHaveBeenCalled();
  });

  it('returns null when embedding model is not configured', async () => {
    const factory = createFactory({ hasEmbeddings: false });
    expect(await factory.getStore('test_table')).toBeNull();
    expect(createLucentVectorStore).not.toHaveBeenCalled();
  });

  it('creates and caches a store via createLucentVectorStore', async () => {
    const factory = createFactory({});
    const store1 = await factory.getStore('leaflets');
    const store2 = await factory.getStore('leaflets');

    expect(store1?.similaritySearchWithScore).toBeTypeOf('function');
    expect(store1).toBe(store2);
    expect(createLucentVectorStore).toHaveBeenCalledTimes(1);
    expect(createLucentVectorStore.mock.calls[0]?.[0]).toMatchObject({
      provider: 'pgvector',
      collectionName: 'leaflets',
      dimensions: 8,
    });
  });

  it('creates separate stores for different collection names', async () => {
    const factory = createFactory({});
    await factory.getStore('leaflets');
    await factory.getStore('drugbank');
    expect(createLucentVectorStore).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent initialisation for the same table', async () => {
    let resolveCreate: (value: unknown) => void = () => undefined;
    createLucentVectorStore.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const factory = createFactory({});
    const pending = Promise.all([
      factory.getStore('concurrent_table'),
      factory.getStore('concurrent_table'),
    ]);

    resolveCreate({
      provider: 'pgvector',
      store: { similaritySearchWithScore: vi.fn(), addDocuments: vi.fn() },
      clear: vi.fn(),
      dispose: vi.fn(),
    });

    const [store1, store2] = await pending;
    expect(store1).toBe(store2);
    expect(createLucentVectorStore).toHaveBeenCalledTimes(1);
  });

  it('passes hasPgVectorExtension when a probe is injected', async () => {
    const factory = createFactory({
      extensions: { vector: true, pg_trgm: true, zhparser: true },
    });
    await factory.getStore('leaflets');
    const args = createLucentVectorStore.mock.calls[0]?.[0] as {
      hasPgVectorExtension?: () => Promise<boolean | null>;
    };
    expect(args.hasPgVectorExtension).toBeTypeOf('function');
    await expect(args.hasPgVectorExtension?.()).resolves.toBe(true);
  });
});
