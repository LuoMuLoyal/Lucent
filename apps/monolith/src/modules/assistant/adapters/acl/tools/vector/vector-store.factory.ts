/**
 * Nest factory for Lucent assistant passage vector stores.
 *
 * Creation logic lives in {@link createLucentVectorStore} so import/rebuild
 * scripts honour the same `VECTOR_PROVIDER` routing.
 */
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../../../../../config/env/env-keys.enum.js';
import { LlmRuntimeService } from '../../../../../../llm-runtime/index.js';
import { PostgresExtensionProbeService } from '../../../../../../prisma/index.js';
import {
  createLucentVectorStore,
  type LucentVectorStoreHandle,
} from './vector-store.create.js';
import { normalizeVectorProvider } from '../../../../../../config/vector/vector-provider.js';
import type { LucentVectorStore } from './vector-store.port.js';

@Injectable()
export class VectorStoreFactory {
  private readonly logger = new Logger(VectorStoreFactory.name);
  private readonly stores = new Map<string, LucentVectorStoreHandle>();
  private readonly initPromises = new Map<string, Promise<void>>();

  constructor(
    private readonly configService: ConfigService,
    private readonly llmRuntime: LlmRuntimeService,
    @Optional()
    private readonly extensionProbe?: PostgresExtensionProbeService,
  ) {}

  /**
   * Returns a lazily-initialised store for the given collection/table, or
   * `null` when the provider is off / misconfigured / missing extensions.
   */
  getStore(collectionName: string): Promise<LucentVectorStore | null> {
    const existing = this.stores.get(collectionName);
    if (existing) return Promise.resolve(existing.store);

    const inFlight = this.initPromises.get(collectionName);
    if (inFlight) {
      return inFlight.then(
        () => this.stores.get(collectionName)?.store ?? null,
      );
    }

    const promise = this.initializeStore(collectionName);
    this.initPromises.set(collectionName, promise);
    return promise.then(() => this.stores.get(collectionName)?.store ?? null);
  }

  private async initializeStore(collectionName: string): Promise<void> {
    const provider = normalizeVectorProvider(
      this.configService.get<string>(EnvKey.VECTOR_PROVIDER) ?? 'pgvector',
    );

    if (provider === 'none') {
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
      const handle = await createLucentVectorStore({
        provider,
        collectionName,
        embeddings,
        dimensions: this.llmRuntime.embeddingDimension,
        databaseUrl:
          this.configService.get<string>(EnvKey.DATABASE_URL) ?? null,
        milvusUrl: this.configService.get<string>(EnvKey.MILVUS_URL) ?? null,
        milvusUsername:
          this.configService.get<string>(EnvKey.MILVUS_USERNAME) ?? null,
        milvusPassword:
          this.configService.get<string>(EnvKey.MILVUS_PASSWORD) ?? null,
        qdrantUrl: this.configService.get<string>(EnvKey.QDRANT_URL) ?? null,
        qdrantApiKey:
          this.configService.get<string>(EnvKey.QDRANT_API_KEY) ?? null,
        chromaUrl: this.configService.get<string>(EnvKey.CHROMA_URL) ?? null,
        ...(this.extensionProbe
          ? {
              hasPgVectorExtension: async () => {
                const probeService = this.extensionProbe;
                if (probeService == null) return null;
                const probe = await probeService.probe();
                if (!probe.ok) return null;
                return probe.extensions.vector;
              },
            }
          : {}),
        log: (message) => {
          this.logger.log(message);
        },
        warn: (message) => {
          this.logger.warn(message);
        },
      });

      if (handle) {
        this.stores.set(collectionName, handle);
      }
    } catch (error) {
      this.logger.warn(
        `Vector store init failed for "${collectionName}" (${provider}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
