/**
 * Shared factory for Lucent assistant passage vector stores.
 *
 * Routes on `VECTOR_PROVIDER`:
 * - `pgvector` (default) — `@langchain/pgvector` on DATABASE_URL; needs
 *   CREATE EXTENSION vector
 * - `qdrant` / `milvus` / `chroma` — external LangChain adapters + URL env
 * - `none` — always returns null (tools soft-degrade)
 *
 * Callers share one store instance per collection / table name.
 */
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PGVectorStore } from '@langchain/pgvector';
import { Client } from 'pg';
import { EnvKey } from '../../../../../../config/env/env-keys.enum.js';
import { LlmRuntimeService } from '../../../../../../llm-runtime/index.js';
import {
  normalizeVectorProvider,
  PostgresExtensionProbeService,
  type VectorProviderChoice,
} from '../../../../../../prisma/index.js';
import {
  toMilvusExpr,
  toQdrantMetadataFilter,
  wrapWithMetadataFilter,
  type LucentVectorStore,
} from './vector-store.port.js';

/** Column layout shared by Lucent pgvector embedding tables. */
const VECTOR_COLUMNS = {
  idColumnName: 'id',
  vectorColumnName: 'embedding',
  contentColumnName: 'document',
  metadataColumnName: 'cmetadata',
} as const;

@Injectable()
export class VectorStoreFactory {
  private readonly logger = new Logger(VectorStoreFactory.name);
  private readonly connectionString: string | null;
  private readonly provider: VectorProviderChoice;
  private readonly stores = new Map<string, LucentVectorStore>();
  private readonly initPromises = new Map<string, Promise<void>>();

  constructor(
    private readonly configService: ConfigService,
    private readonly llmRuntime: LlmRuntimeService,
    @Optional()
    private readonly extensionProbe?: PostgresExtensionProbeService,
  ) {
    this.connectionString =
      this.configService.get<string>(EnvKey.DATABASE_URL) ?? null;
    this.provider = normalizeVectorProvider(
      this.configService.get<string>(EnvKey.VECTOR_PROVIDER) ?? 'pgvector',
    );
  }

  /**
   * Returns a lazily-initialised store for the given collection/table, or
   * `null` when the provider is off / misconfigured / missing extensions.
   */
  getStore(collectionName: string): Promise<LucentVectorStore | null> {
    const existing = this.stores.get(collectionName);
    if (existing) return Promise.resolve(existing);

    const inFlight = this.initPromises.get(collectionName);
    if (inFlight) {
      return inFlight.then(() => this.stores.get(collectionName) ?? null);
    }

    const promise = this.initializeStore(collectionName);
    this.initPromises.set(collectionName, promise);
    return promise.then(() => this.stores.get(collectionName) ?? null);
  }

  private async initializeStore(collectionName: string): Promise<void> {
    if (this.provider === 'none') {
      this.logger.warn(
        `Skipping vector store "${collectionName}": VECTOR_PROVIDER=none`,
      );
      return;
    }

    const embeddings = this.llmRuntime.createEmbeddingModel();
    if (!embeddings) {
      this.logger.warn(
        `Skipping vector store "${collectionName}": embedding model not configured`,
      );
      return;
    }

    try {
      switch (this.provider) {
        case 'pgvector': {
          const store = await this.createPgVectorStore(
            collectionName,
            embeddings,
          );
          if (store) this.stores.set(collectionName, store);
          return;
        }
        case 'qdrant': {
          const store = await this.createQdrantStore(
            collectionName,
            embeddings,
          );
          if (store) this.stores.set(collectionName, store);
          return;
        }
        case 'milvus': {
          const store = await this.createMilvusStore(
            collectionName,
            embeddings,
          );
          if (store) this.stores.set(collectionName, store);
          return;
        }
        case 'chroma': {
          const store = await this.createChromaStore(
            collectionName,
            embeddings,
          );
          if (store) this.stores.set(collectionName, store);
          return;
        }
        default: {
          this.logger.warn(
            `Unknown VECTOR_PROVIDER=${String(this.provider)}; skipping "${collectionName}"`,
          );
        }
      }
    } catch (error) {
      this.logger.warn(
        `Vector store init failed for "${collectionName}" (${this.provider}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async createPgVectorStore(
    tableName: string,
    embeddings: NonNullable<
      ReturnType<LlmRuntimeService['createEmbeddingModel']>
    >,
  ): Promise<LucentVectorStore | null> {
    if (!this.connectionString) {
      this.logger.warn(
        `Skipping pgvector store "${tableName}": DATABASE_URL not configured`,
      );
      return null;
    }

    if (this.extensionProbe) {
      const probe = await this.extensionProbe.probe();
      if (probe.ok && !probe.extensions.vector) {
        this.logger.warn(
          `Skipping pgvector store "${tableName}": CREATE EXTENSION vector is missing`,
        );
        return null;
      }
    }

    const store = new PGVectorStore(embeddings, {
      postgresConnectionOptions: {
        connectionString: this.connectionString,
      },
      tableName,
      columns: VECTOR_COLUMNS,
      distanceStrategy: 'cosine',
    });

    const dimensions = this.llmRuntime.embeddingDimension;
    await store.ensureTableInDatabase(dimensions ?? undefined);

    if (dimensions != null) {
      await store.createHnswIndex({ dimensions });
      const indexed = await this.hasVectorIndex(tableName);
      if (!indexed) {
        this.logger.warn(
          `HNSW index missing on "${tableName}"; vector search will fall back to a sequential scan`,
        );
      }
    } else {
      this.logger.warn(
        `Embedding dimension unknown; skipping HNSW index on "${tableName}"`,
      );
    }

    this.logger.log(`Vector store ready: ${tableName} (pgvector)`);
    return wrapWithMetadataFilter(store, (filter) => filter);
  }

  private async createQdrantStore(
    collectionName: string,
    embeddings: NonNullable<
      ReturnType<LlmRuntimeService['createEmbeddingModel']>
    >,
  ): Promise<LucentVectorStore | null> {
    const url = this.configService.get<string>(EnvKey.QDRANT_URL)?.trim();
    if (!url) {
      this.logger.warn(
        `Skipping Qdrant store "${collectionName}": QDRANT_URL not configured`,
      );
      return null;
    }

    const { QdrantVectorStore } = await import('@langchain/qdrant');
    const apiKey = this.configService.get<string>(EnvKey.QDRANT_API_KEY);
    const store = await QdrantVectorStore.fromExistingCollection(embeddings, {
      url,
      collectionName,
      ...(apiKey ? { apiKey } : {}),
    });
    this.logger.log(`Vector store ready: ${collectionName} (qdrant)`);
    return wrapWithMetadataFilter(store, toQdrantMetadataFilter);
  }

  private async createMilvusStore(
    collectionName: string,
    embeddings: NonNullable<
      ReturnType<LlmRuntimeService['createEmbeddingModel']>
    >,
  ): Promise<LucentVectorStore | null> {
    const address = this.configService.get<string>(EnvKey.MILVUS_URL)?.trim();
    if (!address) {
      this.logger.warn(
        `Skipping Milvus store "${collectionName}": MILVUS_URL not configured`,
      );
      return null;
    }

    const { Milvus } = await import('@langchain/community/vectorstores/milvus');
    const username = this.configService.get<string>(EnvKey.MILVUS_USERNAME);
    const password = this.configService.get<string>(EnvKey.MILVUS_PASSWORD);
    const store = new Milvus(embeddings, {
      collectionName,
      url: address,
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
    });
    this.logger.log(`Vector store ready: ${collectionName} (milvus)`);
    return wrapWithMetadataFilter(store, (filter) => toMilvusExpr(filter));
  }

  private async createChromaStore(
    collectionName: string,
    embeddings: NonNullable<
      ReturnType<LlmRuntimeService['createEmbeddingModel']>
    >,
  ): Promise<LucentVectorStore | null> {
    const url = this.configService.get<string>(EnvKey.CHROMA_URL)?.trim();
    if (!url) {
      this.logger.warn(
        `Skipping Chroma store "${collectionName}": CHROMA_URL not configured`,
      );
      return null;
    }

    const { Chroma } = await import('@langchain/community/vectorstores/chroma');
    const store = await Chroma.fromExistingCollection(embeddings, {
      collectionName,
      url,
    });
    this.logger.log(`Vector store ready: ${collectionName} (chroma)`);
    // Chroma accepts plain metadata equality filters.
    return wrapWithMetadataFilter(store, (filter) => filter);
  }

  private async hasVectorIndex(tableName: string): Promise<boolean> {
    if (!this.connectionString) {
      return false;
    }

    let client: Client | null = null;
    try {
      client = new Client({ connectionString: this.connectionString });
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
      this.logger.warn(
        `Could not verify HNSW index on "${tableName}": ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    } finally {
      if (client != null) {
        await client.end();
      }
    }
  }
}
