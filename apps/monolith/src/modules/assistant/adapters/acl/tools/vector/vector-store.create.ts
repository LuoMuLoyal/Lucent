/**
 * Nest-free Lucent passage vector store constructor.
 *
 * Used by {@link VectorStoreFactory} at runtime and by
 * `scripts/shared/chunking.ts` for ingest so both sides honour
 * `VECTOR_PROVIDER` (and matching URL / DATABASE_URL keys).
 */
import type { Document } from '@langchain/core/documents';
import type { EmbeddingsInterface } from '@langchain/core/embeddings';
import { Client, Pool } from 'pg';
import {
  normalizeVectorProvider,
  type VectorProviderChoice,
} from '../../../../../../config/vector/vector-provider.js';
import {
  toMilvusExpr,
  toQdrantMetadataFilter,
  wrapWithMetadataFilter,
  type LucentVectorStore,
} from './vector-store.port.js';

/** Column layout shared by Lucent pgvector embedding tables. */
export const VECTOR_COLUMNS = {
  idColumnName: 'id',
  vectorColumnName: 'embedding',
  contentColumnName: 'document',
  metadataColumnName: 'cmetadata',
} as const;

export type CreateLucentVectorStoreInput = {
  provider: string;
  collectionName: string;
  embeddings: EmbeddingsInterface;
  dimensions?: number | null;
  databaseUrl?: string | null | undefined;
  milvusUrl?: string | null | undefined;
  milvusUsername?: string | null | undefined;
  milvusPassword?: string | null | undefined;
  qdrantUrl?: string | null | undefined;
  qdrantApiKey?: string | null | undefined;
  chromaUrl?: string | null | undefined;
  /**
   * Optional probe: return false when CREATE EXTENSION vector is missing.
   * `null` / omitted skips the check.
   */
  hasPgVectorExtension?: () => Promise<boolean | null>;
  log?: (message: string) => void;
  warn?: (message: string) => void;
};

export type LucentVectorStoreHandle = {
  provider: VectorProviderChoice;
  store: LucentVectorStore;
  clear(): Promise<void>;
  dispose(): Promise<void>;
};

type DocLike = { pageContent: string; metadata?: Record<string, unknown> };

function asDocuments(docs: DocLike[]): Document[] {
  return docs.map((doc) => ({
    pageContent: doc.pageContent,
    metadata: doc.metadata ?? {},
  }));
}

function wrapWritable(
  inner: {
    similaritySearchWithScore(
      query: string,
      k: number,
      filter?: unknown,
    ): Promise<Array<[Document, number]>>;
    addDocuments(documents: Document[]): Promise<unknown>;
  },
  translate: (filter: Record<string, unknown> | undefined) => unknown,
): LucentVectorStore {
  const searchable = wrapWithMetadataFilter(inner, translate);
  return {
    similaritySearchWithScore:
      searchable.similaritySearchWithScore.bind(searchable),
    addDocuments(documents) {
      return inner.addDocuments(asDocuments(documents));
    },
  };
}

async function hasVectorIndex(
  connectionString: string,
  tableName: string,
  warn: (message: string) => void,
): Promise<boolean> {
  let client: Client | null = null;
  try {
    client = new Client({ connectionString });
    await client.connect();
    const result = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_indexes
        WHERE schemaname = current_schema()
          AND tablename = $1
          AND indexdef ILIKE '%USING hnsw%'`,
      [tableName],
    );
    return Number(result.rows[0]?.count ?? '0') > 0;
  } catch (error) {
    const message = `Could not verify HNSW index on "${tableName}": ${
      error instanceof Error ? error.message : String(error)
    }`;
    console.warn(message);
    warn(message);
    return false;
  } finally {
    if (client != null) {
      await client.end();
    }
  }
}

/**
 * Build a writable + searchable Lucent vector store for one collection/table.
 * Returns `null` when the provider is `none` or required config is missing.
 */
export async function createLucentVectorStore(
  input: CreateLucentVectorStoreInput,
): Promise<LucentVectorStoreHandle | null> {
  const log = input.log ?? (() => undefined);
  const warn =
    input.warn ??
    ((message: string) => {
      console.warn(message);
    });
  const provider = normalizeVectorProvider(input.provider);
  const { collectionName } = input;

  if (provider === 'none') {
    warn(`Skipping vector store "${collectionName}": VECTOR_PROVIDER=none`);
    return null;
  }

  switch (provider) {
    case 'pgvector':
      return createPgvectorHandle(input, log, warn);
    case 'qdrant':
      return createQdrantHandle(input, log, warn);
    case 'milvus':
      return createMilvusHandle(input, log, warn);
    case 'chroma':
      return createChromaHandle(input, log, warn);
    default:
      warn(
        `Unknown VECTOR_PROVIDER=${String(provider)}; skipping "${collectionName}"`,
      );
      return null;
  }
}

async function createPgvectorHandle(
  input: CreateLucentVectorStoreInput,
  log: (message: string) => void,
  warn: (message: string) => void,
): Promise<LucentVectorStoreHandle | null> {
  const { collectionName, embeddings, dimensions } = input;
  const connectionString = input.databaseUrl?.trim() ?? null;
  if (!connectionString) {
    warn(
      `Skipping pgvector store "${collectionName}": DATABASE_URL not configured`,
    );
    return null;
  }

  if (input.hasPgVectorExtension) {
    const present = await input.hasPgVectorExtension();
    if (present === false) {
      warn(
        `Skipping pgvector store "${collectionName}": CREATE EXTENSION vector is missing`,
      );
      return null;
    }
  }

  const { PGVectorStore } = await import('@langchain/pgvector');
  const pool = new Pool({ connectionString, max: 2 });
  const inner = new PGVectorStore(embeddings, {
    pool,
    tableName: collectionName,
    columns: VECTOR_COLUMNS,
    distanceStrategy: 'cosine',
  });

  await inner.ensureTableInDatabase(dimensions ?? undefined);
  if (dimensions != null) {
    await inner.createHnswIndex({ dimensions });
    const indexed = await hasVectorIndex(
      connectionString,
      collectionName,
      warn,
    );
    if (!indexed) {
      warn(
        `HNSW index missing on "${collectionName}"; vector search will fall back to a sequential scan`,
      );
    }
  } else {
    warn(
      `Embedding dimension unknown; skipping HNSW index on "${collectionName}"`,
    );
  }

  log(`Vector store ready: ${collectionName} (pgvector)`);
  return {
    provider: 'pgvector',
    store: wrapWritable(inner, (filter) => filter),
    async clear() {
      await pool.query(`DELETE FROM "${collectionName}"`);
    },
    async dispose() {
      await pool.end();
    },
  };
}

async function createQdrantHandle(
  input: CreateLucentVectorStoreInput,
  log: (message: string) => void,
  warn: (message: string) => void,
): Promise<LucentVectorStoreHandle | null> {
  const url = input.qdrantUrl?.trim();
  if (!url) {
    warn(
      `Skipping Qdrant store "${input.collectionName}": QDRANT_URL not configured`,
    );
    return null;
  }

  const { QdrantVectorStore } = await import('@langchain/qdrant');
  const apiKey = input.qdrantApiKey?.trim();
  const inner = new QdrantVectorStore(input.embeddings, {
    url,
    collectionName: input.collectionName,
    ...(apiKey ? { apiKey } : {}),
  });
  await inner.ensureCollection();
  log(`Vector store ready: ${input.collectionName} (qdrant)`);

  return {
    provider: 'qdrant',
    store: wrapWritable(inner, toQdrantMetadataFilter),
    async clear() {
      await inner.client.deleteCollection(input.collectionName);
      await inner.ensureCollection();
    },
    async dispose() {
      // REST client has no mandatory shutdown.
    },
  };
}

async function createMilvusHandle(
  input: CreateLucentVectorStoreInput,
  log: (message: string) => void,
  warn: (message: string) => void,
): Promise<LucentVectorStoreHandle | null> {
  const address = input.milvusUrl?.trim();
  if (!address) {
    warn(
      `Skipping Milvus store "${input.collectionName}": MILVUS_URL not configured`,
    );
    return null;
  }

  const { Milvus } = await import('@langchain/community/vectorstores/milvus');
  const username = input.milvusUsername?.trim();
  const password = input.milvusPassword?.trim();
  const inner = new Milvus(input.embeddings, {
    collectionName: input.collectionName,
    url: address,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
  });
  await inner.ensureCollection();
  log(`Vector store ready: ${input.collectionName} (milvus)`);

  return {
    provider: 'milvus',
    store: wrapWritable(inner, (filter) => toMilvusExpr(filter)),
    async clear() {
      // Drop + recreate so --embed-force is a full reset.
      try {
        await inner.client.dropCollection({
          collection_name: input.collectionName,
        });
      } catch (error) {
        const message = `Milvus dropCollection("${input.collectionName}") failed: ${
          error instanceof Error ? error.message : String(error)
        }`;
        console.warn(message);
        warn(message);
      }
      await inner.ensureCollection();
    },
    async dispose() {
      // SDK client lifecycle is owned by the LangChain wrapper.
    },
  };
}

async function createChromaHandle(
  input: CreateLucentVectorStoreInput,
  log: (message: string) => void,
  warn: (message: string) => void,
): Promise<LucentVectorStoreHandle | null> {
  const url = input.chromaUrl?.trim();
  if (!url) {
    warn(
      `Skipping Chroma store "${input.collectionName}": CHROMA_URL not configured`,
    );
    return null;
  }

  const { Chroma } = await import('@langchain/community/vectorstores/chroma');
  const inner = new Chroma(input.embeddings, {
    collectionName: input.collectionName,
    url,
  });
  await inner.ensureCollection();
  log(`Vector store ready: ${input.collectionName} (chroma)`);

  return {
    provider: 'chroma',
    store: wrapWritable(inner, (filter) => filter),
    async clear() {
      const collection = await inner.ensureCollection();
      const existing = await collection.get();
      const ids = existing.ids;
      if (ids.length > 0) {
        await collection.delete({ ids });
      }
    },
    async dispose() {
      // HTTP client — nothing to close.
    },
  };
}

export { normalizeVectorProvider };
export type { VectorProviderChoice };
