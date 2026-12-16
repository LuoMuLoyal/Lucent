import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatOpenAI, OpenAIEmbeddings } from '@langchain/openai';
import type {
  LlmRole,
  LlmRuntimePort,
} from '../common/llm/llm-runtime.port.js';
import { LlmNotConfiguredException } from '../common/llm/safety/llm-not-configured.exception.js';
import { AI_MODEL_TIMEOUT_MS } from '../config/app-defaults.constants.js';
import {
  LLM_ROLE_KEYS,
  llmConfig,
  type LlmRoleKeys,
  type ThinkingMode,
} from '../config/services/llm.config.js';
import { RuntimeConfigService } from '../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../config/runtime/runtime-config.types.js';
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_THINKING,
  type ModelProtocol,
} from '../modules/models/domain/shared/model-values.js';
import type { ModelExecutionBinding } from './protocols/binding.js';
import { createPiChatModel } from './protocols/pi-chat-model.js';
import { createGuardedFetch } from './security/outbound-fetch.js';

/**
 * Values the config center may override for one role; all optional, all
 * "absent means: keep the environment baseline".
 */
interface RoleOverrides {
  readonly model: string | null;
  readonly baseUrl: string | null;
  readonly thinking: ThinkingMode | null;
  readonly temperature: number | null;
  readonly maxRetries: number | null;
  readonly timeout: number | null;
}

const NO_OVERRIDES: RoleOverrides = {
  model: null,
  baseUrl: null,
  thinking: null,
  temperature: null,
  maxRetries: null,
  timeout: null,
};

function isThinkingMode(value: string | null): value is ThinkingMode {
  return value === 'auto' || value === 'enabled' || value === 'disabled';
}

/**
 * Concrete LLM runtime service.
 *
 * Builds chat models for operator roles from `AI_PROVIDER` (legacy
 * `openai-compatible` or any pi-ai wire protocol) plus per-role env keys.
 * `openai-completions` (including the legacy alias) still uses LangChain
 * `ChatOpenAI` so DeepSeek/Aliyun thinking quirks and structured-output
 * generators keep working; other protocols go through `createPiChatModel`.
 * Embeddings remain OpenAI-compatible HTTP regardless of chat protocol.
 *
 * Every role is resolved at call time, not at construction: the process
 * takes the environment as its baseline and layers the runtime-config
 * snapshot's AI values on top (plan §7). Precedence is
 * *snapshot > call-site option > environment*. Secrets never take part:
 * `apiKey` comes from the environment only, and the embedding dimension
 * stays a schema invariant rather than a tunable.
 */

const OPERATOR_DEFAULT_TEMPERATURE = 0.2;
@Injectable()
export class LlmRuntimeService implements LlmRuntimePort {
  private readonly logger = new Logger(LlmRuntimeService.name);

  constructor(
    @Inject(llmConfig.KEY)
    private readonly config: ConfigType<typeof llmConfig>,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {}

  // ─── Runtime overrides ───────────────────────────────────────────────────

  /** Values the configuration center declares for this role, if any. */
  private readOverrides(role: LlmRole): RoleOverrides {
    const values = this.runtimeConfig?.getSnapshot().values;
    if (values == null) {
      return NO_OVERRIDES;
    }

    const keys: LlmRoleKeys = LLM_ROLE_KEYS[role];
    const string = (key: LlmRoleKeys['model'] | undefined): string | null => {
      if (key == null) {
        return null;
      }
      const value = values[key];
      return typeof value === 'string' ? value : null;
    };
    const number = (
      key: LlmRoleKeys['temperature'] | undefined,
    ): number | null => {
      if (key == null) {
        return null;
      }
      const value = values[key];
      return typeof value === 'number' ? value : null;
    };

    const thinking = string(keys.thinking);
    return {
      model: string(keys.model),
      baseUrl: string(keys.baseUrl),
      thinking: isThinkingMode(thinking) ? thinking : null,
      temperature: number(keys.temperature),
      maxRetries: number(keys.maxRetries),
      timeout: number(keys.timeout),
    };
  }

  // ─── Availability ────────────────────────────────────────────────────────

  hasRoleConfig(role: LlmRole): boolean {
    const roleConfig = this.config[role];
    const overrides = this.readOverrides(role);
    return (
      this.config.protocol != null &&
      roleConfig.apiKey != null &&
      (overrides.baseUrl ?? roleConfig.baseUrl) != null &&
      (overrides.model ?? roleConfig.model) != null
    );
  }

  /** Returns all roles that are currently configured. */
  getConfiguredRoles(): LlmRole[] {
    const roles: LlmRole[] = [
      'analysis',
      'vision',
      'language',
      'chat',
      'chatCompression',
      'embedding',
    ];
    return roles.filter((role) => this.hasRoleConfig(role));
  }

  /** Returns true when at least one role is configured. */
  isHealthy(): boolean {
    return this.getConfiguredRoles().length > 0;
  }

  // ─── Model info ────────────────────────────────────────────────────────

  /**
   * Effective model name for the role: the runtime override when the operator
   * published one, else the environment baseline. Reported to metrics/spans
   * and persisted with generated content, so it always names the model that
   * actually served the call.
   */
  getModelName(role: LlmRole): string | null {
    return this.readOverrides(role).model ?? this.config[role].model ?? null;
  }

  /**
   * Non-secret execution metadata for the deployment-default role. Used by the
   * user-model resolver to describe "follow deployment default" without
   * leaking the operator key through any public view. The returned `apiKey` is
   * only for building the model inside the server process.
   */
  resolveRoleBinding(role: LlmRole): {
    readonly configured: boolean;
    readonly protocol: ModelProtocol | null;
    readonly apiKey: string | null;
    readonly baseUrl: string | null;
    readonly model: string | null;
    readonly thinking: ThinkingMode;
  } {
    const roleConfig = this.config[role];
    const overrides = this.readOverrides(role);
    return {
      configured: this.hasRoleConfig(role),
      protocol: this.config.protocol,
      apiKey: roleConfig.apiKey,
      baseUrl: overrides.baseUrl ?? roleConfig.baseUrl,
      model: overrides.model ?? roleConfig.model,
      thinking: overrides.thinking ?? roleConfig.thinking ?? 'auto',
    };
  }

  // ─── Chat model ──────────────────────────────────────────────────────────

  createChatModel(
    role: LlmRole,
    options?: {
      timeout?: number;
      temperature?: number;
      maxRetries?: number;
      /** Pins the model for this call; a published override still wins. */
      model?: string;
      /** Pins the endpoint for this call; a published override still wins. */
      baseUrl?: string;
    },
  ): BaseChatModel {
    const protocol = this.config.protocol;
    const roleConfig = this.config[role];
    const overrides = this.readOverrides(role);
    const model = overrides.model ?? options?.model ?? roleConfig.model ?? '';
    const baseUrl =
      overrides.baseUrl ?? options?.baseUrl ?? roleConfig.baseUrl ?? '';
    const timeout = overrides.timeout ?? options?.timeout;
    const temperature = overrides.temperature ?? options?.temperature;
    const maxRetries = overrides.maxRetries ?? options?.maxRetries;
    const thinking = overrides.thinking ?? roleConfig.thinking ?? 'auto';

    // Non-OpenAI wire protocols share the user-model pi-ai path.
    if (protocol != null && protocol !== 'openai-completions') {
      const binding = this.buildOperatorBinding(role, {
        protocol,
        apiKey: roleConfig.apiKey ?? '',
        baseUrl,
        model,
        timeoutMs: timeout ?? AI_MODEL_TIMEOUT_MS,
        temperature: temperature ?? OPERATOR_DEFAULT_TEMPERATURE,
      });
      this.logger.debug(
        `Created pi-ai chat model for role "${role}" (protocol=${protocol}, model=${model || 'n/a'}, baseUrl=${baseUrl || 'n/a'})`,
      );
      return createPiChatModel(binding, {
        // Operator endpoints are deployment-owned (often LAN / private IP).
        guardedFetch: createGuardedFetch({ allowPrivate: true }),
      });
    }

    const fields: ConstructorParameters<typeof ChatOpenAI>[0] = {
      model,
      apiKey: roleConfig.apiKey ?? '',
      configuration: {
        baseURL: baseUrl,
      },
    };

    this.applyProviderQuirks(fields, {
      baseUrl,
      model,
      thinking,
    });

    if (timeout !== undefined) {
      fields.timeout = timeout;
    }
    if (temperature !== undefined) {
      fields.temperature = temperature;
    }
    if (maxRetries !== undefined) {
      fields.maxRetries = maxRetries;
    }

    this.logger.debug(
      `Created ChatOpenAI for role "${role}" (model=${model || 'n/a'}, baseUrl=${baseUrl || 'n/a'})`,
    );

    return new ChatOpenAI(fields);
  }

  /**
   * Creates a chat model for the given role, throwing
   * `LlmNotConfiguredException` if the role is not configured.
   *
   * Use this instead of `createChatModel` when the model is mandatory
   * and a missing configuration should surface as a clear error rather
   * than silently producing a broken model with empty-string credentials.
   *
   * The exception carries the stable `LLM_NOT_CONFIGURED` code so clients can
   * distinguish a deployment that lacks the model from a runtime dependency
   * failure — a distinction that used to be impossible, because both surfaced
   * as `DEPENDENCY_UNAVAILABLE`.
   */
  requireChatModel(
    role: LlmRole,
    options?: {
      timeout?: number;
      temperature?: number;
      maxRetries?: number;
      model?: string;
      baseUrl?: string;
    },
  ): BaseChatModel {
    if (!this.hasRoleConfig(role)) {
      this.logger.warn(
        `requireChatModel called for unconfigured role "${role}" — throwing`,
      );
      throw new LlmNotConfiguredException(role);
    }

    return this.createChatModel(role, options);
  }

  // ─── Embedding model ─────────────────────────────────────────────────────

  /**
   * Embedding vector dimension from `AI_EMBEDDING_DIMENSION`, or `null` when
   * the embedding role is not configured.
   *
   * Exposed so pgvector stores can declare a typed `vector(n)` column and
   * build an HNSW index — an untyped `vector` column cannot back either.
   */
  get embeddingDimension(): number | null {
    if (this.config.protocol == null) {
      return null;
    }
    return this.config.embedding.dimension ?? null;
  }

  createEmbeddingModel(): OpenAIEmbeddings | null {
    const roleConfig = this.config.embedding;
    const overrides = this.readOverrides('embedding');
    const model = overrides.model ?? roleConfig.model;
    const baseUrl = overrides.baseUrl ?? roleConfig.baseUrl;

    // Embeddings always speak the OpenAI embeddings HTTP shape, independent of
    // the chat wire protocol selected by AI_PROVIDER.
    if (
      this.config.protocol == null ||
      !roleConfig.apiKey ||
      !baseUrl ||
      !model
    ) {
      return null;
    }

    this.logger.debug(
      `Created OpenAIEmbeddings (model=${model}, baseUrl=${baseUrl})`,
    );

    return new OpenAIEmbeddings({
      apiKey: roleConfig.apiKey,
      configuration: { baseURL: baseUrl },
      model,
      ...(roleConfig.dimension != null
        ? { dimensions: roleConfig.dimension }
        : {}),
    });
  }

  // ─── Provider quirks ─────────────────────────────────────────────────────

  /**
   * Applies provider-specific adjustments to the ChatOpenAI constructor fields.
   *
   * Two concerns live here and they are deliberately separated:
   *
   * 1. **Thinking mode** — driven by the role's `thinking` setting
   *    (`AI_<ROLE>_THINKING`, falling back to `AI_THINKING`). `disabled` /
   *    `enabled` are honoured on every provider that exposes a switch;
   *    `auto` keeps the legacy detection so existing deployments are unchanged.
   * 2. **Provider quirks** — adjustments required for a provider to work at
   *    all, independent of what the operator asked for.
   *
   * Extend this method when adding support for other providers with
   * non-standard behaviour.
   */
  private buildOperatorBinding(
    role: LlmRole,
    input: {
      protocol: ModelProtocol;
      apiKey: string;
      baseUrl: string;
      model: string;
      timeoutMs: number;
      temperature: number;
    },
  ): ModelExecutionBinding {
    return {
      source: 'operator',
      bindingKey: `operator-role:${role}`,
      providerId: null,
      connectionId: null,
      connectionVersion: null,
      authMethod: 'operator',
      configVersion: `operator-role:${role}`,
      providerName: '部署默认',
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      apiKey: input.apiKey,
      headers: {},
      wireModelId: input.model,
      modelName: input.model,
      capabilities: {
        ...DEFAULT_CAPABILITIES,
        input: role === 'vision' ? ['text', 'image'] : ['text'],
        toolUse: true,
        structuredOutput: 'tools',
      },
      thinking: DEFAULT_THINKING,
      reasoningEffort: null,
      contextWindow: null,
      maxOutputTokens: null,
      compat: null,
      timeoutMs: input.timeoutMs,
      temperature: input.temperature,
    };
  }

  private applyProviderQuirks(
    fields: NonNullable<ConstructorParameters<typeof ChatOpenAI>[0]>,
    roleConfig: {
      baseUrl: string | null;
      model: string | null;
      thinking: ThinkingMode;
    },
  ): void {
    // Thinking quirks only apply on the OpenAI-compatible ChatOpenAI path.
    if (this.config.protocol !== 'openai-completions') {
      return;
    }

    this.applyThinkingMode(fields, roleConfig);
  }

  /**
   * Translates the semantic thinking mode into the provider's own payload.
   *
   * Two rules keep this safe to deploy:
   *
   * - **`auto` never changes existing behaviour.** It reproduces exactly the
   *   legacy detection (DeepSeek host, or an Aliyun-compatible host serving a
   *   `qwen3*` model) and emits nothing anywhere else, so upgrading without
   *   setting the new variables cannot alter a single outbound request.
   * - **An explicit `enabled` / `disabled` is honoured on the recognized
   *   families even when `auto` would have stayed quiet** — e.g. a DeepSeek
   *   model served through an Aliyun-compatible gateway, which is precisely
   *   the case the old detection missed. An unrecognized gateway still gets
   *   nothing, because sending an unknown reasoning field is a
   *   request-validation error on strict OpenAI-compatible servers; the
   *   operator sees no effect instead of a broken request.
   */
  private applyThinkingMode(
    fields: NonNullable<ConstructorParameters<typeof ChatOpenAI>[0]>,
    roleConfig: {
      baseUrl: string | null;
      model: string | null;
      thinking: ThinkingMode;
    },
  ): void {
    const isDeepSeek =
      roleConfig.baseUrl?.includes('api.deepseek.com') === true;
    const isAliyunCompat =
      roleConfig.baseUrl?.includes('aliyuncs.com') === true;
    const explicit =
      roleConfig.thinking === 'enabled' || roleConfig.thinking === 'disabled';

    if (isDeepSeek) {
      const mode: ThinkingMode = explicit ? roleConfig.thinking : 'disabled';
      fields.modelKwargs = {
        thinking: { type: mode === 'enabled' ? 'enabled' : 'disabled' },
      };
      this.logger.debug(`Applied DeepSeek thinking mode: ${mode}`);
      return;
    }

    if (isAliyunCompat) {
      const legacyQwen3 =
        roleConfig.model?.toLowerCase().startsWith('qwen3') === true;
      if (!explicit && !legacyQwen3) {
        return;
      }
      const mode: ThinkingMode = explicit ? roleConfig.thinking : 'disabled';
      fields.modelKwargs = { enable_thinking: mode === 'enabled' };
      this.logger.debug(
        `Applied Aliyun-compatible thinking mode: ${mode} (enable_thinking=${
          mode === 'enabled' ? 'true' : 'false'
        })`,
      );
    }
  }
}
