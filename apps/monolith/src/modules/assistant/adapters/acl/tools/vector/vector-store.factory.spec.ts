// Use vi.hoisted so the mock is available when vi.mock factory runs
const { mockEnsureTable, MockPGVectorStore } = vi.hoisted(() => {
  const mockEnsureTable = vi.fn().mockResolvedValue(undefined);
  class MockPGVectorStore {
    ensureTableInDatabase = mockEnsureTable;
    createHnswIndex = vi.fn().mockResolvedValue(undefined);
    similaritySearchWithScore = vi.fn().mockResolvedValue([]);
  }
  return { mockEnsureTable, MockPGVectorStore };
});

vi.mock('@langchain/pgvector', () => ({
  PGVectorStore: MockPGVectorStore,
}));

vi.mock('@langchain/openai', () => ({
  OpenAIEmbeddings: vi.fn(),
}));

vi.mock('pg', () => {
  class MockClient {
    connect = vi.fn().mockResolvedValue(undefined);
    query = vi.fn().mockResolvedValue({ rows: [{ count: '1' }] });
    end = vi.fn().mockResolvedValue(undefined);
  }
  return { Client: MockClient, Pool: vi.fn() };
});

import type { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../../../../../config/env/env-keys.enum.js';
import type { PostgresExtensionProbeService } from '../../../../../../prisma/index.js';
import { VectorStoreFactory } from './vector-store.factory.js';

describe('VectorStoreFactory', () => {
  function createFactory(options: {
    databaseUrl?: string;
    hasEmbeddings?: boolean;
    vectorProvider?: string;
    extensions?: { vector: boolean; pg_trgm: boolean; zhparser: boolean };
  }): VectorStoreFactory {
    const values: Record<string, string | undefined> = {
      [EnvKey.DATABASE_URL]: options.databaseUrl,
      [EnvKey.VECTOR_PROVIDER]: options.vectorProvider ?? 'pgvector',
    };
    const mockConfig = {
      get: vi.fn((key: string) => values[key]),
    } as unknown as ConfigService;

    const mockLlmRuntime = {
      createEmbeddingModel: vi.fn(() =>
        options.hasEmbeddings === false ? null : ({} as never),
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
    mockEnsureTable.mockResolvedValue(undefined);
  });

  it('returns null when VECTOR_PROVIDER=none', async () => {
    const factory = createFactory({
      databaseUrl: 'postgresql://localhost/db',
      vectorProvider: 'none',
    });
    expect(await factory.getStore('test_table')).toBeNull();
  });

  it('returns null when DATABASE_URL is not configured for pgvector', async () => {
    const factory = createFactory({ databaseUrl: undefined });
    expect(await factory.getStore('test_table')).toBeNull();
  });

  it('returns null when embedding model is not configured', async () => {
    const factory = createFactory({
      databaseUrl: 'postgresql://localhost/db',
      hasEmbeddings: false,
    });
    expect(await factory.getStore('test_table')).toBeNull();
  });

  it('returns null when vector extension is missing under pgvector', async () => {
    const factory = createFactory({
      databaseUrl: 'postgresql://localhost/db',
      extensions: { vector: false, pg_trgm: true, zhparser: true },
    });
    expect(await factory.getStore('leaflets')).toBeNull();
    expect(mockEnsureTable).not.toHaveBeenCalled();
  });

  it('creates a pgvector store when DB, embeddings, and extension are ready', async () => {
    const factory = createFactory({
      databaseUrl: 'postgresql://localhost/db',
      extensions: { vector: true, pg_trgm: true, zhparser: true },
    });
    const store = await factory.getStore('leaflets');

    expect(store).toBeDefined();
    expect(store?.similaritySearchWithScore).toBeTypeOf('function');
    expect(mockEnsureTable).toHaveBeenCalled();
  });

  it('caches the store for subsequent calls with the same table name', async () => {
    const factory = createFactory({
      databaseUrl: 'postgresql://localhost/db',
    });

    const store1 = await factory.getStore('leaflets');
    const store2 = await factory.getStore('leaflets');

    expect(store1).toBe(store2);
    expect(mockEnsureTable).toHaveBeenCalledTimes(1);
  });

  it('creates separate stores for different table names', async () => {
    const factory = createFactory({
      databaseUrl: 'postgresql://localhost/db',
    });

    const store1 = await factory.getStore('leaflets');
    const store2 = await factory.getStore('drugbank');

    expect(mockEnsureTable).toHaveBeenCalledTimes(2);
    expect(store1).toBeDefined();
    expect(store2).toBeDefined();
  });

  it('deduplicates concurrent initialisation for the same table', async () => {
    const factory = createFactory({
      databaseUrl: 'postgresql://localhost/db',
    });

    const [store1, store2] = await Promise.all([
      factory.getStore('concurrent_table'),
      factory.getStore('concurrent_table'),
    ]);

    expect(store1).toBe(store2);
    expect(mockEnsureTable).toHaveBeenCalledTimes(1);
  });
});
