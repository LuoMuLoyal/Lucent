import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  type DomainFailure,
  type DomainFailureCode,
} from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import type { ProblemCode } from '../../../../common/api/problem-catalog.js';
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_THINKING,
  isModelProtocol,
  supportsEffort,
  type ModelAuthMethod,
  type ModelCapabilities,
  type ModelConnectionStatus,
  type ModelProtocol,
  type ThinkingConfig,
  type ThinkingEffort,
} from '../../domain/shared/model-values.js';
import {
  parseProviderConfig,
  splitPage,
  validateDisplayName,
  validateProviderTarget,
  validateTemplateKey,
  decodeCursor,
  type Page,
  type ProviderConfig,
  type ProviderPatch,
  type ProviderRecord,
  type StoredCursor,
} from '../../domain/provider/provider.js';
import { ProviderRepository } from '../../domain/provider/providers.js';
import {
  parseModelCapabilitiesInput,
  parseModelThinkingInput,
  validateModelRecord,
  type ModelPatch,
  type ModelRecord,
  type ModelWrite,
} from '../../domain/model/model.js';
import { ModelRepository } from '../../domain/model/model.js';
import {
  ConnectionRepository,
  parseCloudConfig,
  validateAuthMethod,
  validateConnectionDisplayName,
  type CloudConnectionConfig,
  type ConnectionPatch,
  type ConnectionRecord,
} from '../../domain/connection/connection.js';
import { CredentialRepository } from '../../domain/credential/credential.js';
import {
  SelectionRepository,
  validateSelectionInput,
} from '../../domain/selection/selection.js';
import {
  catalogVersion,
  getCatalogTemplateDetail,
  isTemplateAuthAllowed,
  listCatalogTemplates,
  resolveTemplateModel,
  type CatalogTemplateDetail,
  type CatalogTemplateSummary,
} from './catalog-templates.js';
import {
  CredentialVault,
  type CredentialInput,
  type PreparedCredential,
} from './credential-vault.js';

const DEFAULT_LIMIT = 50;
const LIMIT_MAX = 100;
const HEADER_NAME_PATTERN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/u;
const FORBIDDEN_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'upgrade',
  'te',
  'trailer',
  'proxy-authorization',
]);
const MAX_CUSTOM_HEADERS = 20;
const MAX_ALLOW_LIST = 200;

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

function validationFailure(detail: string): never {
  return fail('validation', 'VALIDATION_FAILED', detail);
}

export interface ConnectionView {
  readonly id: string;
  readonly displayName: string;
  readonly authMethod: ModelAuthMethod;
  readonly status: ModelConnectionStatus;
  readonly modelAllowList: readonly string[] | null;
  readonly cloudConfig: CloudConnectionConfig;
  readonly identitySummary: string | null;
  readonly credentialVersion: number;
  readonly hasCredential: boolean;
  readonly expiresAt: string | null;
  readonly lastVerifiedAt: string | null;
  readonly disconnectedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProviderView {
  readonly id: string;
  readonly templateKey: string | null;
  readonly templateVersion: string | null;
  readonly displayName: string;
  readonly protocol: ModelProtocol | null;
  readonly baseUrl: string | null;
  readonly config: ProviderConfig;
  readonly credentialHeaderNames: readonly string[];
  readonly configVersion: number;
  readonly connections: readonly ConnectionView[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ModelView {
  readonly id: string;
  readonly providerId: string;
  readonly wireModelId: string;
  readonly displayName: string;
  readonly protocol: ModelProtocol;
  readonly capabilities: ModelCapabilities;
  readonly thinking: ThinkingConfig;
  readonly contextWindow: number | null;
  readonly maxOutputTokens: number | null;
  readonly templateModelId: string | null;
  readonly catalogVersion: string | null;
  readonly configVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SelectionView {
  readonly modelId: string | null;
  readonly reasoningEffort: ThinkingEffort | null;
  readonly configVersion: number | null;
  readonly updatedAt: string | null;
}

export interface CreateModelInput {
  readonly wireModelId: string;
  readonly displayName?: string | undefined;
  readonly protocol?: string | undefined;
  readonly capabilities?: unknown;
  readonly thinking?: unknown;
  readonly contextWindow?: number | null | undefined;
  readonly maxOutputTokens?: number | null | undefined;
  readonly templateModelId?: string | null | undefined;
}

export interface CreateProviderInput {
  readonly templateKey?: string | null | undefined;
  readonly displayName?: string | undefined;
  readonly protocol?: string | null | undefined;
  readonly baseUrl?: string | null | undefined;
  readonly config?: unknown;
  readonly credentialHeaderNames?: readonly string[] | undefined;
  readonly models?: readonly CreateModelInput[] | undefined;
  readonly connection?: CreateConnectionInput | undefined;
}

export interface CreateConnectionInput {
  readonly displayName?: string | undefined;
  readonly authMethod: string;
  readonly modelAllowList?: readonly string[] | null | undefined;
  readonly cloudConfig?: unknown;
  readonly credential?: CredentialInput | undefined;
}

export interface PatchConnectionInput {
  readonly displayName?: string | undefined;
  readonly authMethod?: string | undefined;
  readonly modelAllowList?: readonly string[] | null | undefined;
  readonly cloudConfig?: unknown;
  readonly credential?: CredentialInput | undefined;
  readonly clearCredential?: boolean | undefined;
}

export interface PatchProviderInput {
  readonly displayName?: string | undefined;
  readonly protocol?: string | null | undefined;
  readonly baseUrl?: string | null | undefined;
  readonly config?: unknown;
  readonly credentialHeaderNames?: readonly string[] | undefined;
}

export interface PatchModelInput {
  readonly wireModelId?: string | undefined;
  readonly displayName?: string | undefined;
  readonly protocol?: string | undefined;
  readonly capabilities?: unknown;
  readonly thinking?: unknown;
  readonly contextWindow?: number | null | undefined;
  readonly maxOutputTokens?: number | null | undefined;
}

@Injectable()
export class ModelsService {
  constructor(
    private readonly providers: ProviderRepository,
    private readonly models: ModelRepository,
    private readonly connections: ConnectionRepository,
    private readonly credentials: CredentialRepository,
    private readonly selections: SelectionRepository,
    private readonly vault: CredentialVault,
  ) {}

  // ─── Catalog ────────────────────────────────────────────────────────────

  listCatalog(query: {
    readonly q?: string | undefined;
    readonly cursor?: string | undefined;
    readonly limit?: number | undefined;
  }): {
    readonly items: readonly CatalogTemplateSummary[];
    readonly nextCursor: string | null;
  } {
    return listCatalogTemplates({
      q: query.q ?? null,
      cursor: query.cursor ?? null,
      limit: this.clampLimit(query.limit),
    });
  }

  getCatalogTemplate(key: string): CatalogTemplateDetail {
    const detail = getCatalogTemplateDetail(key);
    if (detail == null) {
      fail(
        'not_found',
        'RESOURCE_NOT_FOUND',
        `Unknown catalog template: ${key}`,
      );
    }
    return detail;
  }

  // ─── Providers ──────────────────────────────────────────────────────────

  async listProviders(
    userId: string,
    query: {
      readonly limit?: number | undefined;
      readonly cursor?: string | undefined;
    },
  ): Promise<Page<ProviderView>> {
    const limit = this.clampLimit(query.limit);
    const rows = await this.providers.list(
      userId,
      limit + 1,
      this.parseCursor(query.cursor),
    );
    const page = splitPage(rows, limit, (row) => row);
    const views: ProviderView[] = [];
    for (const row of page.items) {
      views.push(await this.toProviderView(row));
    }
    return { items: views, nextCursor: page.nextCursor };
  }

  async getProvider(userId: string, id: string): Promise<ProviderView> {
    return this.toProviderView(await this.requireProvider(userId, id));
  }

  async createProvider(
    userId: string,
    input: CreateProviderInput,
  ): Promise<ProviderView> {
    const templateKeyResult = validateTemplateKey(input.templateKey ?? null);
    if (!templateKeyResult.ok) validationFailure(templateKeyResult.reason);
    const templateKey = templateKeyResult.value;
    let template: CatalogTemplateDetail | null = null;
    if (templateKey != null) {
      template = getCatalogTemplateDetail(templateKey);
      if (template == null) {
        validationFailure(`Unknown templateKey: ${templateKey}`);
      }
    }
    const config = parseProviderConfig(input.config);
    if (config == null) validationFailure('provider_config_invalid');
    const target = validateProviderTarget({
      templateKey,
      protocol: input.protocol ?? null,
      baseUrl:
        input.baseUrl ??
        (template?.defaultBaseUrl != null ? template.defaultBaseUrl : null),
    });
    if (!target.ok) validationFailure(target.reason);
    const displayNameRaw =
      input.displayName ?? template?.name ?? 'Custom provider';
    const displayName = validateDisplayName(displayNameRaw);
    if (!displayName.ok) validationFailure(displayName.reason);
    const headerNames = this.validateHeaderNames(
      input.connection?.credential?.headers != null
        ? Object.keys(input.connection.credential.headers)
        : (input.credentialHeaderNames ?? []),
    );

    const modelWrites: Omit<ModelWrite, 'providerId'>[] = [];
    for (const modelInput of input.models ?? []) {
      modelWrites.push(
        this.prepareModelWrite({
          userId,
          templateKey,
          templateDefaultProtocol: target.value.protocol,
          templateVersion: template?.catalogVersion ?? null,
          input: modelInput,
        }),
      );
    }

    const connectionInput = input.connection;
    if (connectionInput != null) {
      this.assertConnectionAllowed(templateKey, connectionInput.authMethod);
      this.validateCloudConfig(
        templateKey,
        connectionInput.authMethod,
        parseCloudConfig(connectionInput.cloudConfig) ?? null,
        true,
      );
    }

    const provider = await this.providers.create({
      userId,
      templateKey,
      templateVersion: template?.catalogVersion ?? null,
      displayName: displayName.value,
      protocol: target.value.protocol,
      baseUrl: target.value.baseUrl,
      config,
      credentialHeaderNames: headerNames,
    });
    try {
      for (const write of modelWrites) {
        await this.models.create({ ...write, providerId: provider.id });
      }
      if (connectionInput != null) {
        await this.createConnection(userId, provider, connectionInput);
      }
    } catch (error) {
      // Roll back the provider row if a child write failed (validation
      // already happened, so this is a storage error).
      await this.providers.delete(userId, provider.id);
      throw error;
    }
    return this.toProviderView(provider);
  }

  async patchProvider(
    userId: string,
    id: string,
    input: PatchProviderInput,
  ): Promise<ProviderView> {
    const existing = await this.requireProvider(userId, id);
    const patch: ProviderPatch = {};
    if (input.displayName !== undefined) {
      const name = validateDisplayName(input.displayName);
      if (!name.ok) validationFailure(name.reason);
      patch.displayName = name.value;
    }
    if (input.protocol !== undefined || input.baseUrl !== undefined) {
      const target = validateProviderTarget({
        templateKey: existing.templateKey,
        protocol:
          input.protocol !== undefined ? input.protocol : existing.protocol,
        baseUrl: input.baseUrl !== undefined ? input.baseUrl : existing.baseUrl,
      });
      if (!target.ok) validationFailure(target.reason);
      if (input.protocol !== undefined) patch.protocol = target.value.protocol;
      if (input.baseUrl !== undefined) patch.baseUrl = target.value.baseUrl;
    }
    if (input.config !== undefined) {
      const config = parseProviderConfig(input.config);
      if (config == null) validationFailure('provider_config_invalid');
      patch.config = config;
    }
    if (input.credentialHeaderNames !== undefined) {
      patch.credentialHeaderNames = this.validateHeaderNames(
        input.credentialHeaderNames,
      );
    }

    const targetChanged =
      (patch.baseUrl !== undefined && patch.baseUrl !== existing.baseUrl) ||
      (patch.protocol !== undefined && patch.protocol !== existing.protocol) ||
      (patch.config !== undefined &&
        JSON.stringify(patch.config) !== JSON.stringify(existing.config));

    const updated = await this.providers.update(userId, id, patch);
    if (updated == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    if (targetChanged) {
      await this.invalidateProviderCredentials(userId, id);
    }
    return this.toProviderView(updated);
  }

  async deleteProvider(userId: string, id: string): Promise<{ deleted: true }> {
    const existing = await this.requireProvider(userId, id);
    const modelCount = await this.models.countByProvider(userId, existing.id);
    const connectionCount = await this.connections.countByProvider(
      userId,
      existing.id,
    );
    if (modelCount > 0 || connectionCount > 0) {
      fail('conflict', 'MODEL_PROVIDER_IN_USE');
    }
    const deleted = await this.providers.delete(userId, id);
    if (!deleted) fail('not_found', 'RESOURCE_NOT_FOUND');
    return { deleted: true };
  }

  // ─── Connections ────────────────────────────────────────────────────────

  async createConnectionForProvider(
    userId: string,
    providerId: string,
    input: CreateConnectionInput,
  ): Promise<ProviderView> {
    const provider = await this.requireProvider(userId, providerId);
    await this.createConnection(userId, provider, input);
    return this.toProviderView(provider);
  }

  async patchConnection(
    userId: string,
    id: string,
    input: PatchConnectionInput,
  ): Promise<ConnectionView> {
    const existing = await this.requireConnection(userId, id);
    const provider = await this.requireProvider(userId, existing.providerId);
    const patch: ConnectionPatch = {};
    if (input.displayName !== undefined) {
      const name = validateConnectionDisplayName(input.displayName);
      if (!name.ok) validationFailure(name.reason);
      patch.displayName = name.value;
    }
    if (input.modelAllowList !== undefined) {
      patch.modelAllowList = this.validateAllowList(input.modelAllowList);
    }
    if (input.authMethod !== undefined) {
      const method = validateAuthMethod(input.authMethod);
      if (!method.ok) validationFailure(method.reason);
      this.assertConnectionAllowed(provider.templateKey, method.value);
      if (method.value !== existing.authMethod) {
        // A connection cannot carry one auth method's secret under another.
        await this.credentials.revoke(userId, existing.id);
        await this.credentials.delete(userId, existing.id);
        patch.authMethod = method.value;
        patch.status =
          method.value === 'none'
            ? 'active'
            : method.value === 'oauth'
              ? 'needs_reauth'
              : 'needs_reauth';
        patch.identitySummary = null;
        patch.expiresAt = null;
        patch.credentialVersion = existing.credentialVersion + 1;
      }
    }
    const nextMethod = patch.authMethod ?? existing.authMethod;
    if (input.cloudConfig !== undefined) {
      const parsed = parseCloudConfig(input.cloudConfig);
      if (parsed == null) validationFailure('cloud_config_invalid');
      patch.cloudConfig = parsed;
      if (
        JSON.stringify(parsed) !== JSON.stringify(existing.cloudConfig) &&
        nextMethod !== 'none' &&
        nextMethod !== 'oauth'
      ) {
        // Moving a cloud grant to another resource requires fresh secrets.
        await this.credentials.revoke(userId, existing.id);
        await this.credentials.delete(userId, existing.id);
        patch.status = 'needs_reauth';
        patch.identitySummary = null;
        patch.expiresAt = null;
        patch.credentialVersion = existing.credentialVersion + 1;
      }
    }
    const cloud = patch.cloudConfig ?? existing.cloudConfig;
    if (input.clearCredential === true) {
      await this.credentials.revoke(userId, existing.id);
      await this.credentials.delete(userId, existing.id);
      patch.status = nextMethod === 'none' ? 'active' : 'needs_reauth';
      patch.identitySummary = null;
      patch.expiresAt = null;
      patch.credentialVersion = existing.credentialVersion + 1;
    }
    if (input.cloudConfig !== undefined) {
      this.validateCloudConfig(provider.templateKey, nextMethod, cloud, false);
    }
    if (input.credential !== undefined) {
      if (
        nextMethod === 'oauth' &&
        !input.credential.accessToken &&
        !input.credential.refreshToken
      ) {
        // OAuth credentials are normally obtained via the authorization flow;
        // an empty draft must not look connected.
        this.validateCloudConfig(
          provider.templateKey,
          nextMethod,
          cloud,
          false,
        );
      } else {
        const prepared = this.prepareCredential({
          userId,
          connectionId: existing.id,
          authMethod: nextMethod,
          cloudConfig: cloud,
          credential: input.credential,
        });
        const saved = await this.credentials.upsert(prepared.write);
        patch.status = 'active';
        patch.identitySummary = prepared.identitySummary;
        patch.expiresAt = prepared.expiresAt;
        patch.credentialVersion = saved.version;
        patch.lastVerifiedAt = null;
      }
    }
    const updated = await this.connections.update(userId, id, patch);
    if (updated == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    return this.toConnectionView(updated, await this.hasCredential(userId, id));
  }

  async deleteConnection(
    userId: string,
    id: string,
  ): Promise<{ deleted: true }> {
    const existing = await this.requireConnection(userId, id);
    const selection = await this.selections.findByUser(userId);
    if (selection?.modelId != null) {
      const selected = await this.models.findOwned(userId, selection.modelId);
      if (selected != null && selected.providerId === existing.providerId) {
        const siblings = await this.connections.listByProvider(
          userId,
          existing.providerId,
        );
        const others = siblings.filter(
          (connection) =>
            connection.id !== existing.id && connection.status === 'active',
        );
        if (others.length === 0) {
          fail('conflict', 'MODEL_CONNECTION_IN_USE');
        }
      }
    }
    await this.credentials.delete(userId, id);
    const deleted = await this.connections.delete(userId, id);
    if (!deleted) fail('not_found', 'RESOURCE_NOT_FOUND');
    return { deleted: true };
  }

  // ─── Configured models ──────────────────────────────────────────────────

  async listModels(
    userId: string,
    query: {
      readonly limit?: number | undefined;
      readonly cursor?: string | undefined;
    },
  ): Promise<Page<ModelView>> {
    const limit = this.clampLimit(query.limit);
    const rows = await this.models.list(
      userId,
      limit + 1,
      this.parseCursor(query.cursor),
    );
    const page = splitPage(rows, limit, (row) => row);
    return { items: page.items.map(toModelView), nextCursor: page.nextCursor };
  }

  async createModel(
    userId: string,
    input: CreateModelInput & { readonly providerId: string },
  ): Promise<ModelView> {
    const provider = await this.requireProvider(userId, input.providerId);
    const write = this.prepareModelWrite({
      userId,
      templateKey: provider.templateKey,
      templateDefaultProtocol: provider.protocol,
      templateVersion: provider.templateVersion,
      input,
    });
    const created = await this.models.create({
      ...write,
      providerId: provider.id,
    });
    return toModelView(created);
  }

  async patchModel(
    userId: string,
    id: string,
    input: PatchModelInput,
  ): Promise<ModelView> {
    const existing = await this.requireModel(userId, id);
    const patch: ModelPatch = {};
    if (input.wireModelId !== undefined) patch.wireModelId = input.wireModelId;
    if (input.displayName !== undefined) patch.displayName = input.displayName;
    if (input.protocol !== undefined) {
      if (!isModelProtocol(input.protocol))
        validationFailure('protocol_invalid');
      patch.protocol = input.protocol;
    }
    let capabilities = existing.capabilities;
    if (input.capabilities !== undefined) {
      const parsed = parseModelCapabilitiesInput(input.capabilities);
      if (!parsed.ok) validationFailure(parsed.reason);
      capabilities = parsed.value;
      patch.capabilities = capabilities;
    }
    let thinking = existing.thinking;
    if (input.thinking !== undefined) {
      const parsed = parseModelThinkingInput(input.thinking);
      if (!parsed.ok) validationFailure(parsed.reason);
      thinking = parsed.value;
      patch.thinking = thinking;
    }
    if (input.contextWindow !== undefined) {
      patch.contextWindow = input.contextWindow;
    }
    if (input.maxOutputTokens !== undefined) {
      patch.maxOutputTokens = input.maxOutputTokens;
    }
    const validated = validateModelRecord({
      wireModelId: patch.wireModelId ?? existing.wireModelId,
      displayName: patch.displayName ?? existing.displayName,
      protocol: patch.protocol ?? existing.protocol,
      capabilities,
      thinking,
      contextWindow:
        patch.contextWindow !== undefined
          ? patch.contextWindow
          : existing.contextWindow,
      maxOutputTokens:
        patch.maxOutputTokens !== undefined
          ? patch.maxOutputTokens
          : existing.maxOutputTokens,
    });
    if (!validated.ok) validationFailure(validated.reason);
    patch.wireModelId = validated.value.wireModelId;
    patch.displayName = validated.value.displayName;
    patch.protocol = validated.value.protocol;
    const updated = await this.models.update(userId, id, patch);
    if (updated == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    // If the selected model's effort is no longer declared, fall back to the
    // model default rather than silently sending an unsupported effort.
    const selection = await this.selections.findByUser(userId);
    if (
      selection?.modelId === updated.id &&
      selection.reasoningEffort != null &&
      !supportsEffort(updated.thinking, selection.reasoningEffort)
    ) {
      await this.selections.upsert(userId, {
        modelId: updated.id,
        reasoningEffort: null,
      });
    }
    return toModelView(updated);
  }

  async deleteModel(userId: string, id: string): Promise<{ deleted: true }> {
    await this.requireModel(userId, id);
    const referenced = await this.selections.countByModel(id);
    if (referenced > 0) {
      fail('conflict', 'MODEL_IN_USE');
    }
    const deleted = await this.models.delete(userId, id);
    if (!deleted) fail('not_found', 'RESOURCE_NOT_FOUND');
    return { deleted: true };
  }

  // ─── Selection ──────────────────────────────────────────────────────────

  async getSelection(userId: string): Promise<SelectionView> {
    const record = await this.selections.findByUser(userId);
    if (record == null) {
      return {
        modelId: null,
        reasoningEffort: null,
        configVersion: null,
        updatedAt: null,
      };
    }
    return {
      modelId: record.modelId,
      reasoningEffort: record.reasoningEffort,
      configVersion: record.configVersion,
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  async putSelection(
    userId: string,
    input: {
      readonly modelId: string | null;
      readonly reasoningEffort: string | null;
    },
  ): Promise<SelectionView> {
    if (input.modelId === null) {
      if (input.reasoningEffort !== null) {
        fail('validation', 'MODEL_SELECTION_INVALID');
      }
      await this.selections.clear(userId);
      return this.getSelection(userId);
    }
    const model = await this.models.findOwned(userId, input.modelId);
    const validated = validateSelectionInput({
      modelId: input.modelId,
      reasoningEffort: input.reasoningEffort,
      model,
    });
    if (!validated.ok) {
      fail(
        'validation',
        validated.reason === 'reasoning_effort_unsupported'
          ? 'MODEL_REASONING_UNSUPPORTED'
          : 'MODEL_SELECTION_INVALID',
      );
    }
    await this.selections.upsert(userId, validated.value);
    return this.getSelection(userId);
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  private clampLimit(limit: number | undefined): number {
    if (limit === undefined) return DEFAULT_LIMIT;
    return Math.min(Math.max(limit, 1), LIMIT_MAX);
  }

  private parseCursor(cursor: string | undefined): StoredCursor | null {
    if (cursor === undefined || cursor.length === 0) return null;
    const decoded = decodeCursor(cursor);
    if (decoded == null) validationFailure('cursor_invalid');
    return decoded;
  }

  private async requireProvider(
    userId: string,
    id: string,
  ): Promise<ProviderRecord> {
    const provider = await this.providers.findOwned(userId, id);
    if (provider == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    return provider;
  }

  private async requireConnection(
    userId: string,
    id: string,
  ): Promise<ConnectionRecord> {
    const connection = await this.connections.findOwned(userId, id);
    if (connection == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    return connection;
  }

  private async requireModel(userId: string, id: string): Promise<ModelRecord> {
    const model = await this.models.findOwned(userId, id);
    if (model == null) fail('not_found', 'RESOURCE_NOT_FOUND');
    return model;
  }

  private validateHeaderNames(names: readonly string[]): string[] {
    if (names.length > MAX_CUSTOM_HEADERS) {
      validationFailure('too_many_headers');
    }
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of names) {
      const name = raw.trim();
      const lower = name.toLowerCase();
      if (
        name.length === 0 ||
        name.length > 64 ||
        !HEADER_NAME_PATTERN.test(name) ||
        FORBIDDEN_HEADERS.has(lower) ||
        seen.has(lower)
      ) {
        validationFailure('header_name_invalid');
      }
      seen.add(lower);
      out.push(name);
    }
    return out;
  }

  private prepareModelWrite(args: {
    readonly userId: string;
    readonly templateKey: string | null;
    readonly templateDefaultProtocol: ModelProtocol | null;
    readonly templateVersion: string | null;
    readonly input: CreateModelInput;
  }): Omit<ModelWrite, 'providerId'> {
    const { input } = args;
    const catalogModelId = input.templateModelId ?? input.wireModelId;
    const catalog =
      args.templateKey == null
        ? null
        : resolveTemplateModel(args.templateKey, catalogModelId);
    const protocolRaw =
      input.protocol ?? catalog?.protocol ?? args.templateDefaultProtocol;
    if (protocolRaw == null) {
      validationFailure('protocol_required');
    }
    if (!isModelProtocol(protocolRaw)) validationFailure('protocol_invalid');
    const capabilities =
      input.capabilities !== undefined
        ? this.parseCapabilitiesOrFail(input.capabilities)
        : (catalog?.capabilities ?? DEFAULT_CAPABILITIES);
    const thinking =
      input.thinking !== undefined
        ? this.parseThinkingOrFail(input.thinking)
        : (catalog?.thinking ?? DEFAULT_THINKING);
    const contextWindow =
      input.contextWindow !== undefined
        ? input.contextWindow
        : (catalog?.contextWindow ?? null);
    const maxOutputTokens =
      input.maxOutputTokens !== undefined
        ? input.maxOutputTokens
        : (catalog?.maxOutputTokens ?? null);
    const displayNameRaw =
      input.displayName ?? catalog?.name ?? input.wireModelId;
    const validated = validateModelRecord({
      wireModelId: input.wireModelId,
      displayName: displayNameRaw,
      protocol: protocolRaw,
      capabilities,
      thinking,
      contextWindow,
      maxOutputTokens,
    });
    if (!validated.ok) validationFailure(validated.reason);
    return {
      userId: args.userId,
      wireModelId: validated.value.wireModelId,
      displayName: validated.value.displayName,
      protocol: validated.value.protocol,
      capabilities,
      thinking,
      contextWindow,
      maxOutputTokens,
      templateModelId: input.templateModelId ?? catalog?.id ?? null,
      catalogVersion: catalog == null ? null : catalogVersion(),
      templateVersion: args.templateVersion,
    };
  }

  private parseCapabilitiesOrFail(value: unknown): ModelCapabilities {
    const parsed = parseModelCapabilitiesInput(value);
    if (!parsed.ok) validationFailure(parsed.reason);
    return parsed.value;
  }

  private parseThinkingOrFail(value: unknown): ThinkingConfig {
    const parsed = parseModelThinkingInput(value);
    if (!parsed.ok) validationFailure(parsed.reason);
    return parsed.value;
  }

  private assertConnectionAllowed(
    templateKey: string | null,
    authMethodRaw: string,
  ): ModelAuthMethod {
    const method = validateAuthMethod(authMethodRaw);
    if (!method.ok) validationFailure(method.reason);
    if (
      templateKey != null &&
      !isTemplateAuthAllowed(templateKey, method.value)
    ) {
      fail('validation', 'MODEL_AUTH_METHOD_UNSUPPORTED');
    }
    if (method.value === 'aws_instance_identity') {
      fail('validation', 'MODEL_AUTH_METHOD_UNSUPPORTED');
    }
    return method.value;
  }

  private validateCloudConfig(
    templateKey: string | null,
    authMethodRaw: string,
    cloudInput: CloudConnectionConfig | null,
    requireFields: boolean,
  ): CloudConnectionConfig {
    if (cloudInput == null) validationFailure('cloud_config_invalid');
    if (!requireFields) return cloudInput;
    const method = authMethodRaw as ModelAuthMethod;
    if (method.startsWith('aws_')) {
      if (cloudInput.region == null) validationFailure('aws_region_required');
      if (
        (method === 'aws_assume_role' || method === 'aws_web_identity') &&
        cloudInput.roleArn == null
      ) {
        validationFailure('aws_role_arn_required');
      }
    }
    if (method.startsWith('gcp_')) {
      if (cloudInput.project == null || cloudInput.location == null) {
        validationFailure('gcp_project_location_required');
      }
    }
    if (method.startsWith('azure_')) {
      if (cloudInput.resourceEndpoint == null) {
        validationFailure('azure_endpoint_required');
      }
      if (method === 'azure_identity' && cloudInput.tenantId == null) {
        validationFailure('azure_tenant_required');
      }
    }
    if (method === 'cloudflare_token') {
      if (cloudInput.accountId == null) {
        validationFailure('cloudflare_account_required');
      }
      if (
        templateKey === 'cloudflare-ai-gateway' &&
        cloudInput.gatewayId == null
      ) {
        validationFailure('cloudflare_gateway_required');
      }
    }
    return cloudInput;
  }

  private prepareCredential(args: {
    readonly userId: string;
    readonly connectionId: string;
    readonly authMethod: ModelAuthMethod;
    readonly cloudConfig: CloudConnectionConfig;
    readonly credential: CredentialInput;
  }): PreparedCredential {
    const prepared = this.vault.prepare({
      connectionId: args.connectionId,
      userId: args.userId,
      authMethod: args.authMethod,
      cloudConfig: args.cloudConfig,
      credential: args.credential,
    });
    if ('error' in prepared) {
      if (prepared.error === 'encryption_key_unconfigured') {
        fail('validation', 'MODEL_CREDENTIAL_REQUIRED', prepared.error);
      }
      if (
        prepared.error.endsWith('_invalid') ||
        prepared.error.includes('instance_identity')
      ) {
        fail('validation', 'MODEL_CREDENTIAL_INVALID', prepared.error);
      }
      fail('validation', 'MODEL_CREDENTIAL_REQUIRED', prepared.error);
    }
    return prepared;
  }

  private async createConnection(
    userId: string,
    provider: ProviderRecord,
    input: CreateConnectionInput,
  ): Promise<ConnectionRecord> {
    const method = this.assertConnectionAllowed(
      provider.templateKey,
      input.authMethod,
    );
    const parsedCloud = parseCloudConfig(input.cloudConfig);
    if (parsedCloud == null) validationFailure('cloud_config_invalid');
    const cloud = this.validateCloudConfig(
      provider.templateKey,
      method,
      parsedCloud,
      true,
    );
    const name =
      input.displayName ??
      `${provider.displayName} ${method === 'oauth' ? 'OAuth' : method.replaceAll('_', ' ')}`;
    const validatedName = validateConnectionDisplayName(name);
    if (!validatedName.ok) validationFailure(validatedName.reason);
    const allowList = this.validateAllowList(input.modelAllowList ?? null);
    const needsCredential = method !== 'none' && method !== 'oauth';
    let prepared: PreparedCredential | null = null;
    if (needsCredential) {
      if (input.credential == null) {
        fail('validation', 'MODEL_CREDENTIAL_REQUIRED', 'credential_required');
      }
      prepared = this.prepareCredential({
        userId,
        connectionId: 'pending',
        authMethod: method,
        cloudConfig: cloud,
        credential: input.credential,
      });
    } else if (method === 'none' && input.credential != null) {
      validationFailure('credential_unexpected');
    }
    const status: ModelConnectionStatus =
      method === 'oauth' ? 'needs_reauth' : 'active';
    const initial = await this.connections.create({
      providerId: provider.id,
      userId,
      displayName: validatedName.value,
      authMethod: method,
      status,
      modelAllowList: allowList,
      cloudConfig: cloud,
      identitySummary: null,
      expiresAt: null,
      disconnectedAt: null,
    });
    if (prepared != null) {
      const write = await this.credentials.upsert({
        ...prepared.write,
        connectionId: initial.id,
      });
      await this.connections.update(userId, initial.id, {
        status: 'active',
        identitySummary: prepared.identitySummary,
        expiresAt: prepared.expiresAt,
        credentialVersion: write.version,
      });
    }
    return initial;
  }

  private validateAllowList(input: readonly string[] | null): string[] | null {
    if (input === null) return null;
    if (input.length > MAX_ALLOW_LIST) {
      validationFailure('model_allow_list_too_long');
    }
    const out: string[] = [];
    for (const item of input) {
      if (
        typeof item !== 'string' ||
        item.trim().length === 0 ||
        item.length > 200
      ) {
        validationFailure('model_allow_list_invalid');
      }
      out.push(item.trim());
    }
    return [...new Set(out)];
  }

  private async invalidateProviderCredentials(
    userId: string,
    providerId: string,
  ): Promise<void> {
    const connections = await this.connections.listByProvider(
      userId,
      providerId,
    );
    for (const connection of connections) {
      if (connection.authMethod === 'none') continue;
      await this.credentials.revoke(userId, connection.id);
      await this.credentials.delete(userId, connection.id);
      await this.connections.update(userId, connection.id, {
        status: 'needs_reauth',
        identitySummary: null,
        expiresAt: null,
        credentialVersion: connection.credentialVersion + 1,
      });
    }
  }

  private async hasCredential(
    userId: string,
    connectionId: string,
  ): Promise<boolean> {
    const record = await this.credentials.readByConnection(
      userId,
      connectionId,
    );
    return record != null && record.revokedAt == null;
  }

  private async toProviderView(
    provider: ProviderRecord,
  ): Promise<ProviderView> {
    const connections = await this.connections.listByProvider(
      provider.userId,
      provider.id,
    );
    const views: ConnectionView[] = [];
    for (const connection of connections) {
      views.push(
        this.toConnectionView(
          connection,
          await this.hasCredential(provider.userId, connection.id),
        ),
      );
    }
    return {
      id: provider.id,
      templateKey: provider.templateKey,
      templateVersion: provider.templateVersion,
      displayName: provider.displayName,
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      config: provider.config,
      credentialHeaderNames: provider.credentialHeaderNames,
      configVersion: provider.configVersion,
      connections: views,
      createdAt: provider.createdAt.toISOString(),
      updatedAt: provider.updatedAt.toISOString(),
    };
  }

  private toConnectionView(
    connection: ConnectionRecord,
    hasCredential: boolean,
  ): ConnectionView {
    return {
      id: connection.id,
      displayName: connection.displayName,
      authMethod: connection.authMethod,
      status: connection.status,
      modelAllowList: connection.modelAllowList,
      cloudConfig: connection.cloudConfig,
      identitySummary: connection.identitySummary,
      credentialVersion: connection.credentialVersion,
      hasCredential,
      expiresAt: connection.expiresAt?.toISOString() ?? null,
      lastVerifiedAt: connection.lastVerifiedAt?.toISOString() ?? null,
      disconnectedAt: connection.disconnectedAt?.toISOString() ?? null,
      createdAt: connection.createdAt.toISOString(),
      updatedAt: connection.updatedAt.toISOString(),
    };
  }
}

export function toModelView(model: ModelRecord): ModelView {
  return {
    id: model.id,
    providerId: model.providerId,
    wireModelId: model.wireModelId,
    displayName: model.displayName,
    protocol: model.protocol,
    capabilities: model.capabilities,
    thinking: model.thinking,
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxOutputTokens,
    templateModelId: model.templateModelId,
    catalogVersion: model.catalogVersion,
    configVersion: model.configVersion,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
  };
}
