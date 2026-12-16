import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HumanMessage } from '@langchain/core/messages';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import {
  createDomainFailure,
  type DomainFailure,
  type DomainFailureCode,
} from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import type { ProblemCode } from '../../../../common/api/problem-catalog.js';
import {
  normalizeBaseUrl,
  isModelProtocol,
} from '../../domain/shared/model-values.js';
import { ModelsService } from './models.js';
import { ModelExecutionService } from './model-execution.js';
import { CredentialVault } from './credential-vault.js';
import { ProviderRepository } from '../../domain/provider/providers.js';
import { ModelRepository } from '../../domain/model/model.js';
import { ConnectionRepository } from '../../domain/connection/connection.js';
import { CredentialRepository } from '../../domain/credential/credential.js';
import { OAuthStateRepository } from '../../domain/oauth/oauth-state.js';
import {
  assertOutboundUrlAllowed,
  createGuardedFetch,
  OutboundTargetBlockedError,
} from '../../../../llm-runtime/security/outbound-fetch.js';
import type { ModelAuthMethod } from '../../domain/shared/model-values.js';

const DISCOVERY_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DISCOVERY_PAGE_SIZE = 100;

export interface DiscoveredModelItem {
  readonly id: string;
  readonly displayName: string | null;
}

export interface DiscoveryResult {
  readonly supported: boolean;
  readonly ok: boolean;
  readonly classification: string | null;
  readonly items: readonly DiscoveredModelItem[];
  readonly nextCursor: string | null;
}

export interface ProviderTestResult {
  readonly ok: boolean;
  readonly classification: string;
  readonly checked: 'catalog' | 'models' | 'none';
  readonly modelCount: number | null;
}

export interface ConfiguredModelTestResult {
  readonly ok: boolean;
  readonly classification: string;
  readonly latencyMs: number;
  readonly providerName: string | null;
  readonly modelId: string | null;
  readonly modelName: string | null;
}

export interface OAuthUnavailableResult {
  readonly available: false;
  readonly reason: 'oauth_not_supported';
  readonly connectionId: string;
}

export interface OAuthAttemptReservedResult {
  readonly attemptId: string;
  readonly status: string;
  readonly available: false;
  readonly reason: 'oauth_not_supported';
}

function fail(
  kind: Parameters<typeof createDomainFailure>[0]['kind'],
  code: ProblemCode,
  detail?: string,
): never {
  const failure: DomainFailure = createDomainFailure({
    kind,
    code: code as DomainFailureCode,
    ...(detail == null ? {} : { detail }),
  });
  throw new DomainFailureException(failure);
}

const OPENAI_FAMILY = new Set([
  'openai-completions',
  'openai-responses',
  'openai-codex-responses',
  'azure-openai-responses',
]);

function classifyStatus(status: number): string {
  if (status === 401 || status === 403) return 'auth_rejected';
  if (status === 429) return 'rate_limited';
  if (status === 404) return 'model_or_endpoint_not_found';
  if (status >= 500) return 'upstream_unavailable';
  if (status >= 400) return 'request_rejected';
  return 'request_failed';
}

function classifyError(error: unknown): string {
  if (error instanceof OutboundTargetBlockedError) {
    return 'endpoint_blocked';
  }
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'timeout';
    }
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') return classifyStatus(status);
    return 'unreachable';
  }
  return 'unreachable';
}

@Injectable()
export class ModelProbeService {
  private readonly logger = new Logger(ModelProbeService.name);
  private guardedFetchCache: typeof globalThis.fetch | null = null;

  constructor(
    private readonly providers: ProviderRepository,
    private readonly models: ModelRepository,
    private readonly connections: ConnectionRepository,
    private readonly credentials: CredentialRepository,
    private readonly oauthStates: OAuthStateRepository,
    private readonly vault: CredentialVault,
    private readonly modelExecution: ModelExecutionService,
    private readonly modelsService: ModelsService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  /**
   * Probes a draft custom endpoint for model ids. Never persists the draft
   * key/headers; responses are bounded and never echoed back to the caller.
   */
  async discoverModels(input: {
    readonly baseUrl: string;
    readonly protocol: string;
    readonly apiKey?: string | undefined;
    readonly headers?: Readonly<Record<string, string>> | undefined;
    readonly cursor?: string | undefined;
  }): Promise<DiscoveryResult> {
    if (!isModelProtocol(input.protocol)) {
      fail('validation', 'VALIDATION_FAILED', 'protocol_invalid');
    }
    const baseUrl = normalizeBaseUrl(input.baseUrl);
    if (baseUrl == null) {
      fail('validation', 'VALIDATION_FAILED', 'base_url_invalid');
    }
    if (
      !OPENAI_FAMILY.has(input.protocol) &&
      input.protocol !== 'anthropic-messages'
    ) {
      return {
        supported: false,
        ok: false,
        classification: 'discovery_not_supported',
        items: [],
        nextCursor: null,
      };
    }
    const offset = this.parseCursor(input.cursor);
    try {
      await assertOutboundUrlAllowed(baseUrl, {
        allowPrivate: this.allowPrivate(),
      });
    } catch (error) {
      this.logger.warn(`Discovery endpoint rejected: ${classifyError(error)}`);
      return {
        supported: true,
        ok: false,
        classification: 'endpoint_blocked',
        items: [],
        nextCursor: null,
      };
    }
    const url = this.modelsUrl(baseUrl, input.protocol, offset);
    const headers: Record<string, string> = {
      accept: 'application/json',
      ...(input.headers ?? {}),
    };
    if (input.protocol === 'anthropic-messages') {
      if (input.apiKey != null) headers['x-api-key'] = input.apiKey;
      if (headers['anthropic-version'] == null) {
        headers['anthropic-version'] = '2023-06-01';
      }
    } else if (input.apiKey != null) {
      headers['authorization'] = `Bearer ${input.apiKey}`;
    }
    try {
      const response = await this.guardedFetch()(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
      });
      if (!response.ok) {
        return {
          supported: true,
          ok: false,
          classification: classifyStatus(response.status),
          items: [],
          nextCursor: null,
        };
      }
      const text = await response.text();
      if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
        return {
          supported: true,
          ok: false,
          classification: 'response_too_large',
          items: [],
          nextCursor: null,
        };
      }
      const parsed = this.parseModelsPayload(text, input.protocol, offset);
      return { supported: true, ...parsed };
      // eslint-disable-next-line error-handling/no-silent-catch -- failure is returned as a classified probe result, not swallowed
    } catch (error) {
      return {
        supported: true,
        ok: false,
        classification: classifyError(error),
        items: [],
        nextCursor: null,
      };
    }
  }

  async testProvider(
    userId: string,
    providerId: string,
  ): Promise<ProviderTestResult> {
    const provider = await this.providers.findOwned(userId, providerId);
    if (provider == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    const connections = await this.connections.listByProvider(
      userId,
      provider.id,
    );
    if (connections.length === 0) {
      return {
        ok: false,
        classification: 'credential_missing',
        checked: 'none',
        modelCount: null,
      };
    }
    if (provider.templateKey != null) {
      const template = this.modelsService.getCatalogTemplate(
        provider.templateKey,
      );
      const count = template.models.length;
      return {
        ok: true,
        classification: 'ok',
        checked: 'catalog',
        modelCount: count,
      };
    }
    const active = [...connections]
      .filter((connection) => connection.status === 'active')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    if (active.length === 0) {
      return {
        ok: false,
        classification: 'auth_unavailable',
        checked: 'none',
        modelCount: null,
      };
    }
    for (const connection of active) {
      if (
        connection.authMethod !== 'api_key' &&
        connection.authMethod !== 'none'
      ) {
        continue;
      }
      const auth = await this.readConnectionAuth(userId, connection);
      if (!auth.ok) {
        return {
          ok: false,
          classification: auth.reason,
          checked: 'none',
          modelCount: null,
        };
      }
      if (provider.baseUrl == null || provider.protocol == null) {
        return {
          ok: false,
          classification: 'endpoint_missing',
          checked: 'none',
          modelCount: null,
        };
      }
      const result = await this.discoverModels({
        baseUrl: provider.baseUrl,
        protocol: provider.protocol,
        ...(auth.apiKey != null ? { apiKey: auth.apiKey } : {}),
        headers: auth.headers,
      });
      if (!result.supported) {
        return {
          ok: false,
          classification: 'discovery_not_supported',
          checked: 'none',
          modelCount: null,
        };
      }
      return {
        ok: result.ok,
        classification: result.ok
          ? 'ok'
          : (result.classification ?? 'request_failed'),
        checked: 'models',
        modelCount: result.ok ? result.items.length : null,
      };
    }
    return {
      ok: false,
      classification: 'auth_unavailable',
      checked: 'none',
      modelCount: null,
    };
  }

  async testConfiguredModel(
    userId: string,
    modelId: string,
  ): Promise<ConfiguredModelTestResult> {
    const model = await this.models.findOwned(userId, modelId);
    if (model == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    const resolution = await this.modelExecution.resolveConfiguredModel(
      userId,
      modelId,
    );
    if (!resolution.ok) {
      return {
        ok: false,
        classification: resolution.unavailable.reason,
        latencyMs: 0,
        providerName: resolution.unavailable.providerName,
        modelId: resolution.unavailable.modelId,
        modelName: resolution.unavailable.modelName,
      };
    }
    const binding = resolution.binding;
    const started = performance.now();
    try {
      const chatModel = this.modelExecution.createChatModel(binding);
      await chatModel.invoke([new HumanMessage('Reply with OK.')]);
      return {
        ok: true,
        classification: 'ok',
        latencyMs: Math.round(performance.now() - started),
        providerName: binding.providerName,
        modelId: binding.wireModelId,
        modelName: binding.modelName,
      };
      // eslint-disable-next-line error-handling/no-silent-catch -- failure is returned as a classified probe result, not swallowed
    } catch (error) {
      return {
        ok: false,
        classification: classifyError(error),
        latencyMs: Math.round(performance.now() - started),
        providerName: binding.providerName,
        modelId: binding.wireModelId,
        modelName: binding.modelName,
      };
    }
  }

  async startOAuth(
    userId: string,
    connectionId: string,
  ): Promise<OAuthUnavailableResult> {
    const connection = await this.connections.findOwned(userId, connectionId);
    if (connection == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    if (connection.authMethod !== 'oauth') {
      fail('validation', 'MODEL_AUTH_METHOD_UNSUPPORTED');
    }
    return {
      available: false,
      reason: 'oauth_not_supported',
      connectionId: connection.id,
    };
  }

  async getOAuthAttempt(
    userId: string,
    attemptId: string,
  ): Promise<OAuthAttemptReservedResult> {
    const attempt = await this.oauthStates.findOwnedAttempt(userId, attemptId);
    if (attempt == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    return {
      attemptId: attempt.id,
      status: attempt.status,
      available: false,
      reason: 'oauth_not_supported',
    };
  }

  async cancelOAuthAttempt(
    userId: string,
    attemptId: string,
  ): Promise<OAuthAttemptReservedResult> {
    const attempt = await this.oauthStates.findOwnedAttempt(userId, attemptId);
    if (attempt == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    const updated =
      attempt.status === 'pending'
        ? await this.oauthStates.update(attempt.id, { status: 'cancelled' })
        : attempt;
    return {
      attemptId: attempt.id,
      status: updated?.status ?? attempt.status,
      available: false,
      reason: 'oauth_not_supported',
    };
  }

  // ─── internals ──────────────────────────────────────────────────────────

  private allowPrivate(): boolean {
    const raw =
      this.configService?.get<string>(
        EnvKey.ASSISTANT_MODEL_ALLOW_PRIVATE_ENDPOINTS,
      ) ?? 'false';
    return raw.trim().toLowerCase() === 'true';
  }

  private guardedFetch(): typeof globalThis.fetch {
    if (this.guardedFetchCache != null) return this.guardedFetchCache;
    this.guardedFetchCache = createGuardedFetch({
      allowPrivate: this.allowPrivate(),
    });
    return this.guardedFetchCache;
  }

  private parseCursor(cursor: string | undefined): number {
    if (cursor == null || cursor.length === 0) return 0;
    if (!/^\d+$/u.test(cursor)) {
      fail('validation', 'VALIDATION_FAILED', 'cursor_invalid');
    }
    return Number(cursor);
  }

  private modelsUrl(baseUrl: string, protocol: string, offset: number): string {
    if (protocol === 'anthropic-messages') {
      const url = new URL(`${baseUrl}/v1/models`);
      if (offset > 0) url.searchParams.set('after_id', String(offset));
      return url.toString();
    }
    return `${baseUrl}/models`;
  }

  private parseModelsPayload(
    text: string,
    protocol: string,
    offset: number,
  ): {
    ok: boolean;
    classification: string | null;
    items: DiscoveredModelItem[];
    nextCursor: string | null;
  } {
    let payload: unknown;
    try {
      payload = JSON.parse(text);
      // eslint-disable-next-line error-handling/no-silent-catch -- malformed upstream JSON maps to bad_response
    } catch {
      return {
        ok: false,
        classification: 'bad_response',
        items: [],
        nextCursor: null,
      };
    }
    const record =
      typeof payload === 'object' && payload !== null
        ? (payload as Record<string, unknown>)
        : {};
    const source = Array.isArray(record['data'])
      ? record['data']
      : Array.isArray(payload)
        ? payload
        : [];
    const items: DiscoveredModelItem[] = [];
    for (const entry of source) {
      const entryRecord =
        typeof entry === 'object' && entry !== null
          ? (entry as Record<string, unknown>)
          : {};
      const id = entryRecord['id'] ?? entryRecord['name'];
      if (typeof id !== 'string' || id.length === 0) continue;
      const normalizedId =
        protocol === 'anthropic-messages' && id.startsWith('models/')
          ? id.slice('models/'.length)
          : id;
      const display =
        entryRecord['display_name'] ??
        entryRecord['displayName'] ??
        entryRecord['name'];
      items.push({
        id: normalizedId,
        displayName:
          typeof display === 'string' && display !== normalizedId
            ? display
            : null,
      });
    }
    const sorted = [
      ...new Map(items.map((item) => [item.id, item])).values(),
    ].sort((a, b) => a.id.localeCompare(b.id));
    if (protocol !== 'anthropic-messages') {
      const page = sorted.slice(offset, offset + DISCOVERY_PAGE_SIZE);
      const nextOffset = offset + page.length;
      return {
        ok: true,
        classification: null,
        items: page,
        nextCursor: nextOffset < sorted.length ? String(nextOffset) : null,
      };
    }
    return {
      ok: true,
      classification: null,
      items: sorted,
      nextCursor:
        typeof record['last_id'] === 'string' && record['has_more'] === true
          ? record['last_id']
          : null,
    };
  }

  private async readConnectionAuth(
    userId: string,
    connection: {
      id: string;
      authMethod: ModelAuthMethod;
    },
  ): Promise<
    | { ok: true; apiKey: string | null; headers: Record<string, string> }
    | { ok: false; reason: 'credential_missing' | 'credential_invalid' }
  > {
    if (connection.authMethod === 'none') {
      return { ok: true, apiKey: null, headers: {} };
    }
    const record = await this.credentials.readByConnection(
      userId,
      connection.id,
    );
    if (record == null || record.revokedAt != null) {
      return { ok: false, reason: 'credential_missing' };
    }
    try {
      const payload = this.vault.openPayload(record);
      if (payload == null || typeof payload.apiKey !== 'string') {
        return { ok: false, reason: 'credential_invalid' };
      }
      return {
        ok: true,
        apiKey: payload.apiKey,
        headers: payload.headers == null ? {} : { ...payload.headers },
      };
    } catch (error) {
      this.logger.warn(
        `Failed to open credential for probe on connection ${connection.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { ok: false, reason: 'credential_invalid' };
    }
  }
}
