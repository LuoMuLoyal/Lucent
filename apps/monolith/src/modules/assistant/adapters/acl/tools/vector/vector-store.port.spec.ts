import { describe, expect, it } from 'vitest';
import {
  toMilvusExpr,
  toQdrantMetadataFilter,
  wrapWithMetadataFilter,
} from './vector-store.port.js';

describe('vector-store filter adapters', () => {
  it('builds a Qdrant must/match filter from Lucent metadata', () => {
    expect(toQdrantMetadataFilter({ drugbankId: 'DB00001' })).toEqual({
      must: [
        {
          key: 'metadata.drugbankId',
          match: { value: 'DB00001' },
        },
      ],
    });
    expect(toQdrantMetadataFilter(undefined)).toBeUndefined();
  });

  it('builds a Milvus expr from Lucent metadata', () => {
    expect(toMilvusExpr({ drugbankId: 'DB00001', n: 2 })).toBe(
      'drugbankId == "DB00001" && n == 2',
    );
  });

  it('wraps a store so callers keep Lucent filter shape', async () => {
    const seen: unknown[] = [];
    const inner = {
      similaritySearchWithScore(
        _q: string,
        _k: number,
        filter?: unknown,
      ): Promise<Array<[never, number]>> {
        seen.push(filter);
        return Promise.resolve([]);
      },
    };
    const wrapped = wrapWithMetadataFilter(inner, toQdrantMetadataFilter);
    await wrapped.similaritySearchWithScore('q', 3, { drugbankId: 'DB1' });
    expect(seen[0]).toEqual({
      must: [{ key: 'metadata.drugbankId', match: { value: 'DB1' } }],
    });
  });
});
