import type { Document } from '@langchain/core/documents';

/**
 * Lucent-facing vector store surface used by assistant passage tools.
 *
 * `filter` is always Lucent metadata equality (e.g. `{ drugbankId: 'DB00001' }`);
 * adapters translate that into each backend's native filter dialect.
 */
export type LucentVectorStore = {
  similaritySearchWithScore(
    query: string,
    k: number,
    filter?: Record<string, unknown>,
  ): Promise<Array<[Document, number]>>;
  /** Ingest path — same documents the rebuild scripts write. */
  addDocuments(
    documents: Array<{
      pageContent: string;
      metadata?: Record<string, unknown>;
    }>,
  ): Promise<unknown>;
};

/** Translate Lucent metadata equality into a Qdrant payload filter. */
export function toQdrantMetadataFilter(
  filter: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (filter == null || Object.keys(filter).length === 0) {
    return undefined;
  }
  return {
    must: Object.entries(filter).map(([key, value]) => ({
      key: `metadata.${key}`,
      match: { value },
    })),
  };
}

/** Translate Lucent metadata equality into a Milvus boolean expression. */
export function toMilvusExpr(
  filter: Record<string, unknown> | undefined,
): string | undefined {
  if (filter == null || Object.keys(filter).length === 0) {
    return undefined;
  }
  return Object.entries(filter)
    .map(([key, value]) => {
      if (typeof value === 'string') {
        return `${key} == "${value.replaceAll('"', '\\"')}"`;
      }
      if (typeof value === 'number' || typeof value === 'boolean') {
        return `${key} == ${String(value)}`;
      }
      return `${key} == "${String(value)}"`;
    })
    .join(' && ');
}

/**
 * Wrap a LangChain-style store whose filter dialect differs from Lucent's
 * metadata equality map.
 */
export function wrapWithMetadataFilter(
  store: {
    similaritySearchWithScore(
      query: string,
      k: number,
      filter?: unknown,
    ): Promise<Array<[Document, number]>>;
    addDocuments?(
      documents: Array<{
        pageContent: string;
        metadata?: Record<string, unknown>;
      }>,
    ): Promise<unknown>;
  },
  translate: (filter: Record<string, unknown> | undefined) => unknown,
): Pick<LucentVectorStore, 'similaritySearchWithScore'> {
  return {
    similaritySearchWithScore(query, k, filter) {
      return store.similaritySearchWithScore(query, k, translate(filter));
    },
  };
}
