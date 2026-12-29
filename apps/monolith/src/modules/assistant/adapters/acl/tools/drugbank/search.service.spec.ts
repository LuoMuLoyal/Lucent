import { AssistantToolDrugbankEntityResolveService } from './entity-resolve.service.js';
import { AssistantToolDrugbankSearchService } from './search.service.js';
import { EnvKey } from '../../../../../../config/env/env-keys.enum.js';
import type { RuntimeConfigPort } from '../../../../../../config/runtime/runtime-config.types.js';
import {
  decodeVectorCursor,
  encodeVectorCursor,
} from '../vector/vector-cursor.js';

function prismaWithDrugbank(rows: unknown[]) {
  const collection = {
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    select: vi.fn(),
    all: vi.fn().mockResolvedValue(rows),
  };
  collection.where.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  return { prisma: { orm: { DrugbankDrug: collection } } as never };
}

const mockSimilaritySearchWithScore = vi.fn();
const mockEnsureTable = vi.fn();

const mockVectorStore = {
  similaritySearchWithScore: mockSimilaritySearchWithScore,
  ensureTableInDatabase: mockEnsureTable,
};

vi.mock('@langchain/pgvector', () => ({
  // Constructor mock: PGVectorStore is instantiated with `new` — Vitest 4
  // requires a function (not arrow) implementation for constructibility.
  // oxlint-disable-next-line prefer-arrow-callback
  PGVectorStore: vi.fn().mockImplementation(function () {
    return mockVectorStore;
  }),
}));

vi.mock('@langchain/openai', () => ({
  OpenAIEmbeddings: vi.fn(),
}));

/**
 * Mock VectorStoreFactory that returns the shared mockVectorStore.
 */
const mockVectorStoreFactory = {
  getStore: vi.fn().mockResolvedValue(mockVectorStore),
};

describe('AssistantToolDrugbankSearchService', () => {
  beforeEach(() => {
    mockSimilaritySearchWithScore.mockReset();
    mockEnsureTable.mockReset();
  });

  it('round-trips vector cursor payloads', () => {
    expect(
      decodeVectorCursor(
        encodeVectorCursor({
          offset: 4,
          limit: 4,
          queryHash: 'abc',
        }),
        { warn: () => {} } as never,
      ),
    ).toEqual({
      offset: 4,
      limit: 4,
      queryHash: 'abc',
    });
  });

  it('searches passages only inside resolved DrugBank entities', async () => {
    mockSimilaritySearchWithScore.mockResolvedValue([
      [
        {
          pageContent: 'Ibuprofen is a nonsteroidal anti-inflammatory drug.',
          metadata: {
            drugbankId: 'DB01050',
            drugName: 'Ibuprofen',
            field: 'description',
          },
        },
        0.93,
      ],
    ]);

    const resolveService = new AssistantToolDrugbankEntityResolveService(
      prismaWithDrugbank([
        {
          drugbankId: 'DB01050',
          name: 'Ibuprofen',
          casNumber: '15687-27-1',
          unii: 'WK2XYI10QM',
        },
      ]).prisma,
    );

    const service = new AssistantToolDrugbankSearchService(
      mockVectorStoreFactory as never,
      resolveService,
    );
    const result = await service.search({
      userId: 'user-1',
      locale: 'en',
      userMessage: 'Ibuprofen mechanism',
      enabledContextSources: [],
      memoryEnabled: false,
    });

    expect(result.result['passages']).toHaveLength(1);
    expect(result.source.tables).toContain('drugbank_drugs');
  });

  it('clamps the passage window to the limit published in the snapshot', async () => {
    mockSimilaritySearchWithScore.mockResolvedValue([]);

    const resolveService = new AssistantToolDrugbankEntityResolveService(
      prismaWithDrugbank([]).prisma,
    );
    const runtime: RuntimeConfigPort = {
      getSnapshot: () => ({
        values: { [EnvKey.ASSISTANT_VECTOR_MAX_LIMIT]: 1 } as never,
        version: 'test#1',
        source: 'remote',
        revision: 'test',
        seq: 1,
      }),
      getVersion: () => 'test#1',
      applyDocument: () => ({ ok: true, version: 'test#1', changed: [] }),
      subscribe: () => () => undefined,
    };

    const service = new AssistantToolDrugbankSearchService(
      mockVectorStoreFactory as never,
      resolveService,
      runtime,
    );
    await service.search({
      userId: 'user-1',
      locale: 'en',
      userMessage: '{"query":"mechanism of action","limit":4}',
      toolArgs: { drugbankId: 'DB01050' },
      enabledContextSources: [],
      memoryEnabled: false,
    });

    // 一页 1 条 + 1 条探测是否还有下一页。
    expect(mockSimilaritySearchWithScore).toHaveBeenCalledWith(
      'mechanism of action',
      2,
      { drugbankId: 'DB01050' },
    );
  });

  it('returns empty coverage when no resolved entity scope is supplied', async () => {
    const resolveService = new AssistantToolDrugbankEntityResolveService(
      prismaWithDrugbank([]).prisma,
    );

    const service = new AssistantToolDrugbankSearchService(
      mockVectorStoreFactory as never,
      resolveService,
    );
    const result = await service.search({
      userId: 'user-1',
      locale: 'en',
      userMessage: 'Unknown molecule',
      enabledContextSources: [],
      memoryEnabled: false,
    });

    expect(result.coverage.status).toBe('empty');
  });

  it('marks a missing vector store as unavailable rather than as no evidence', async () => {
    mockVectorStoreFactory.getStore.mockResolvedValueOnce(null);
    const resolveService = new AssistantToolDrugbankEntityResolveService(
      prismaWithDrugbank([
        {
          drugbankId: 'DB01050',
          name: 'Ibuprofen',
          casNumber: '15687-27-1',
          unii: 'WK2XYI10QM',
        },
      ]).prisma,
    );

    const service = new AssistantToolDrugbankSearchService(
      mockVectorStoreFactory as never,
      resolveService,
    );
    const result = await service.search({
      userId: 'user-1',
      locale: 'en',
      userMessage: 'Ibuprofen mechanism',
      enabledContextSources: [],
      memoryEnabled: false,
    });

    // 旧实现把这条也写成 coverage.empty + "no evidence"，模型读起来与"确实没查到"
    // 完全一样，于是"向量库没配好"被说成"数据里没有"。
    expect(result.result['verifiability']).toBe('unavailable');
    expect(result.coverage.reason).toContain('not configured');
    expect(result.confidence.reason).toContain('unavailable');
  });

  it('keeps an unresolved scope as empty and names the actionable argument', async () => {
    const resolveService = new AssistantToolDrugbankEntityResolveService(
      prismaWithDrugbank([]).prisma,
    );

    const service = new AssistantToolDrugbankSearchService(
      mockVectorStoreFactory as never,
      resolveService,
    );
    const result = await service.search({
      userId: 'user-1',
      locale: 'en',
      userMessage: 'Unknown molecule',
      enabledContextSources: [],
      memoryEnabled: false,
    });

    expect(result.coverage.status).toBe('empty');
    expect(result.coverage.reason).toContain('drugbankId');
    expect(result.result['verifiability']).toBe('citable');
  });
});
