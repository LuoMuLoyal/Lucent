import { createHash } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import { AI_MODEL_TIMEOUT_MS } from '../../../../config/app-defaults.constants.js';
import { LlmRuntimeService } from '../../../../llm-runtime/llm-runtime.service.js';
import {
  bindingToGeneratedBy,
  type GeneratedBy,
  type ModelExecutionBinding,
  type ModelExecutionResolution,
  type ModelExecutionUnavailable,
} from '../../../../llm-runtime/protocols/binding.js';
import { createPiChatModel } from '../../../../llm-runtime/protocols/pi-chat-model.js';
import { createGuardedFetch } from '../../../../llm-runtime/security/outbound-fetch.js';
import { findBuiltinCatalogModel } from '../../../../llm-runtime/catalog/catalog.js';
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_THINKING,
  type ModelCapabilities,
  type ThinkingEffort,
} from '../../domain/shared/model-values.js';
import { resolveEffectiveEffort } from '../../domain/selection/selection.js';
import { SelectionRepository } from '../../domain/selection/selection.js';
import { ModelRepository } from '../../domain/model/model.js';
import { ProviderRepository } from '../../domain/provider/providers.js';
import { ConnectionRepository } from '../../domain/connection/connection.js';
import { CredentialRepository } from '../../domain/credential/credential.js';
import { CredentialVault } from './credential-vault.js';

const DEFAULT_TEMPERATURE = 0.2;
const OPERATOR_PROVIDER_NAME = '部署默认';

export interface EffectiveModelInfo {
  readonly source: 'operator' | 'user';
  readonly providerName: string | null;
  readonly modelId: string | null;
  readonly modelName: string | null;
  readonly reasoningEffort: ThinkingEffort | null;
  readonly availableEfforts: readonly ThinkingEffort[];
  readonly defaultEffort: ThinkingEffort | null;
  readonly capabilities: ModelCapabilities;
  readonly configVersion: string | null;
  readonly usable: boolean;
  readonly unavailableReason: ModelExecutionUnavailable['reason'] | null;
  readonly generatedBy: GeneratedBy | null;
}

export interface ResolvedTurnModel {
  readonly binding: ModelExecutionBinding | null;
  readonly unavailable: ModelExecutionUnavailable | null;
  readonly generatedBy: GeneratedBy | null;
  readonly info: EffectiveModelInfo;
}

@Injectable()
export class ModelExecutionService {
  private readonly logger = new Logger(ModelExecutionService.name);
  private guardedFetchCache: typeof globalThis.fetch | null = null;

  constructor(
    private readonly selections: SelectionRepository,
    private readonly models: ModelRepository,
    private readonly providers: ProviderRepository,
    private readonly connections: ConnectionRepository,
    private readonly credentials: CredentialRepository,
    private readonly vault: CredentialVault,
    private readonly llmRuntime: LlmRuntimeService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  /**
   * Resolves one immutable binding for the user's current selection, or the
   * deployment default when no explicit user model is selected. Missing,
   * revoked, tampered, or not-yet-supported (OAuth/cloud) credentials resolve
   * to an honest unavailable result — never to the operator model.
   */
  async resolveTurnModel(userId: string): Promise<ResolvedTurnModel> {
    const resolution = await this.resolveExecution(userId);
    if (!resolution.ok) {
      return {
        binding: null,
        unavailable: resolution.unavailable,
        generatedBy: null,
        info: this.infoFromUnavailable(resolution.unavailable),
      };
    }
    const binding = resolution.binding;
    const generatedBy = bindingToGeneratedBy(binding);
    return {
      binding,
      unavailable: null,
      generatedBy,
      info: {
        source: binding.source,
        providerName: binding.providerName,
        modelId: binding.wireModelId,
        modelName: binding.modelName,
        reasoningEffort: binding.reasoningEffort,
        availableEfforts: binding.thinking.levels.map((level) => level.effort),
        defaultEffort: binding.thinking.defaultEffort,
        capabilities: binding.capabilities,
        configVersion: binding.configVersion,
        usable: true,
        unavailableReason: null,
        generatedBy,
      },
    };
  }

  async resolveExecution(userId: string): Promise<ModelExecutionResolution> {
    const selection = await this.selections.findByUser(userId);
    if (selection == null || selection.modelId == null) {
      return this.resolveOperatorDefault();
    }
    return this.resolveUserModel(
      userId,
      selection.modelId,
      selection.reasoningEffort,
    );
  }

  /**
   * Resolves one specific owned model with the model-default effort. Used by
   * explicit per-model test / probe actions, never by automatic fallback.
   */
  async resolveConfiguredModel(
    userId: string,
    modelId: string,
  ): Promise<ModelExecutionResolution> {
    return this.resolveUserModel(userId, modelId, null);
  }

  private async resolveUserModel(
    userId: string,
    modelId: string,
    selectedEffort: ThinkingEffort | null,
  ): Promise<ModelExecutionResolution> {
    const model = await this.models.findOwned(userId, modelId);
    if (model == null) {
      return unavailable('user', 'model_missing', null, null, null);
    }
    const provider = await this.providers.findOwned(userId, model.providerId);
    if (provider == null) {
      return unavailable(
        'user',
        'model_missing',
        null,
        model.wireModelId,
        model.displayName,
      );
    }
    const effort = resolveEffectiveEffort(model, selectedEffort);
    if (!effort.ok) {
      return unavailable(
        'user',
        'reasoning_unsupported',
        provider.displayName,
        model.wireModelId,
        model.displayName,
      );
    }
    const connections = await this.connections.listByProvider(
      userId,
      provider.id,
    );
    const eligible = connections.filter(
      (connection) =>
        connection.modelAllowList == null ||
        connection.modelAllowList.includes(model.wireModelId),
    );
    if (eligible.length === 0) {
      return unavailable(
        'user',
        'connection_missing',
        provider.displayName,
        model.wireModelId,
        model.displayName,
      );
    }
    const ordered = [...eligible].sort((a, b) => {
      const time = a.createdAt.getTime() - b.createdAt.getTime();
      return time !== 0 ? time : a.id.localeCompare(b.id);
    });
    let lastReason: ModelExecutionUnavailable['reason'] = 'connection_missing';
    for (const connection of ordered) {
      if (connection.status === 'disconnected') {
        lastReason = 'connection_disconnected';
        continue;
      }
      if (connection.status !== 'active') {
        lastReason = 'auth_unavailable';
        continue;
      }
      if (
        connection.authMethod !== 'none' &&
        connection.authMethod !== 'api_key'
      ) {
        // OAuth and cloud identity flows are reserved; report unavailable
        // instead of falling back to the operator model.
        lastReason = 'auth_unavailable';
        continue;
      }
      let apiKey: string | null = null;
      let headers: Record<string, string> = {};
      let credentialVersion = 0;
      if (connection.authMethod === 'api_key') {
        const record = await this.credentials.readByConnection(
          userId,
          connection.id,
        );
        if (record == null || record.revokedAt != null) {
          lastReason = 'credential_missing';
          continue;
        }
        credentialVersion = record.version;
        try {
          const payload = this.vault.openPayload(record);
          if (payload == null || typeof payload.apiKey !== 'string') {
            lastReason = 'credential_invalid';
            continue;
          }
          apiKey = payload.apiKey;
          if (payload.headers != null) headers = { ...payload.headers };
        } catch (error) {
          this.logger.warn(
            `Failed to open model credential for connection ${connection.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          lastReason = 'credential_invalid';
          continue;
        }
      }
      const protocol = model.protocol;
      const baseUrl = provider.baseUrl;
      if (baseUrl == null) {
        lastReason = 'endpoint_blocked';
        continue;
      }
      const catalogModel =
        provider.templateKey == null
          ? null
          : findBuiltinCatalogModel(
              provider.templateKey,
              model.templateModelId ?? model.wireModelId,
            );
      const effectiveEffort = effort.effort;
      const binding: ModelExecutionBinding = {
        source: 'user',
        bindingKey: `user:${userId}:${provider.id}:${model.id}:${connection.id}:${String(connection.credentialVersion)}:${String(credentialVersion)}:${effectiveEffort ?? 'default'}`,
        providerId: provider.id,
        connectionId: connection.id,
        connectionVersion: connection.credentialVersion,
        authMethod: connection.authMethod,
        configVersion: `p${String(provider.configVersion)}:m${String(model.configVersion)}:c${String(connection.credentialVersion)}:v${String(credentialVersion)}:${effectiveEffort ?? 'default'}`,
        providerName: provider.displayName,
        protocol,
        baseUrl,
        apiKey,
        headers,
        wireModelId: model.wireModelId,
        modelName: model.displayName,
        capabilities: model.capabilities,
        thinking: model.thinking,
        reasoningEffort: effectiveEffort,
        contextWindow: model.contextWindow,
        maxOutputTokens: model.maxOutputTokens,
        compat: catalogModel?.compat ?? null,
        timeoutMs: AI_MODEL_TIMEOUT_MS,
        temperature: DEFAULT_TEMPERATURE,
      };
      return { ok: true, binding };
    }
    return unavailable(
      'user',
      lastReason,
      provider.displayName,
      model.wireModelId,
      model.displayName,
    );
  }

  /** Builds a LangChain model from a resolved binding (operator and user share pi-ai). */
  createChatModel(binding: ModelExecutionBinding): BaseChatModel {
    return createPiChatModel(binding, {
      // Operator endpoints are deployment-owned (often private); user endpoints
      // stay behind ASSISTANT_MODEL_ALLOW_PRIVATE_ENDPOINTS.
      guardedFetch:
        binding.source === 'operator'
          ? createGuardedFetch({ allowPrivate: true })
          : this.guardedFetch(),
    });
  }

  /** Convenience for callers that need both pieces in one step. */
  async createTurnModel(userId: string): Promise<{
    readonly resolved: ResolvedTurnModel;
    readonly model: BaseChatModel | null;
  }> {
    const resolved = await this.resolveTurnModel(userId);
    if (resolved.binding == null) return { resolved, model: null };
    return { resolved, model: this.createChatModel(resolved.binding) };
  }

  private resolveOperatorDefault(): ModelExecutionResolution {
    const info = this.llmRuntime.resolveRoleBinding('chat');
    if (
      !info.configured ||
      info.protocol == null ||
      info.baseUrl == null ||
      info.model == null ||
      info.apiKey == null
    ) {
      return unavailable(
        'operator',
        'not_configured',
        OPERATOR_PROVIDER_NAME,
        null,
        null,
      );
    }
    const hash = createHash('sha256')
      .update(`${info.protocol}|${info.model}|${info.baseUrl}|${info.thinking}`)
      .digest('hex')
      .slice(0, 12);
    const binding: ModelExecutionBinding = {
      source: 'operator',
      bindingKey: `operator:${hash}`,
      providerId: null,
      connectionId: null,
      connectionVersion: null,
      authMethod: 'operator',
      configVersion: `operator:${hash}`,
      providerName: OPERATOR_PROVIDER_NAME,
      protocol: info.protocol,
      baseUrl: info.baseUrl,
      apiKey: info.apiKey,
      headers: {},
      wireModelId: info.model,
      modelName: info.model,
      capabilities: {
        ...DEFAULT_CAPABILITIES,
        input: ['text', 'image'],
        toolUse: true,
        structuredOutput: 'tools',
      },
      thinking: DEFAULT_THINKING,
      reasoningEffort: null,
      contextWindow: null,
      maxOutputTokens: null,
      compat: null,
      timeoutMs: AI_MODEL_TIMEOUT_MS,
      temperature: DEFAULT_TEMPERATURE,
    };
    return { ok: true, binding };
  }

  private infoFromUnavailable(
    unavailable: ModelExecutionUnavailable,
  ): EffectiveModelInfo {
    return {
      source: unavailable.source,
      providerName: unavailable.providerName,
      modelId: unavailable.modelId,
      modelName: unavailable.modelName,
      reasoningEffort: null,
      availableEfforts: [],
      defaultEffort: null,
      capabilities: DEFAULT_CAPABILITIES,
      configVersion: null,
      usable: false,
      unavailableReason: unavailable.reason,
      generatedBy: null,
    };
  }

  private guardedFetch(): typeof globalThis.fetch {
    if (this.guardedFetchCache != null) return this.guardedFetchCache;
    const raw =
      this.configService?.get<string>(
        EnvKey.ASSISTANT_MODEL_ALLOW_PRIVATE_ENDPOINTS,
      ) ?? 'false';
    this.guardedFetchCache = createGuardedFetch({
      allowPrivate: raw.trim().toLowerCase() === 'true',
    });
    return this.guardedFetchCache;
  }
}

function unavailable(
  source: 'operator' | 'user',
  reason: ModelExecutionUnavailable['reason'],
  providerName: string | null,
  modelId: string | null,
  modelName: string | null,
): {
  readonly ok: false;
  readonly unavailable: ModelExecutionUnavailable;
} {
  return {
    ok: false,
    unavailable: { source, reason, providerName, modelId, modelName },
  };
}
