import { describe, expect, it, vi } from 'vitest';
import { ModelExecutionService } from './model-execution.js';
import { CredentialVault } from './credential-vault.js';
import type { ModelSecrets } from '../ports/secrets.js';
import type { ModelRecord } from '../../domain/model/model.js';
import type { ProviderRecord } from '../../domain/provider/provider.js';
import type { ConnectionRecord } from '../../domain/connection/connection.js';
import type { CredentialRecord } from '../../domain/credential/credential.js';
import type { SelectionRecord } from '../../domain/selection/selection.js';
import type { LlmRuntimeService } from '../../../../llm-runtime/llm-runtime.service.js';

const provider: ProviderRecord = {
  id: 'p1',
  userId: 'u1',
  templateKey: null,
  templateVersion: null,
  displayName: 'My gateway',
  protocol: 'openai-completions',
  baseUrl: 'https://gateway.example/v1',
  config: {},
  credentialHeaderNames: ['X-Tenant'],
  configVersion: 2,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const model: ModelRecord = {
  id: 'm1',
  providerId: 'p1',
  userId: 'u1',
  wireModelId: 'deepseek-chat',
  displayName: 'DeepSeek Chat',
  protocol: 'openai-completions',
  capabilities: {
    input: ['text', 'image'],
    toolUse: true,
    structuredOutput: 'tools',
  },
  thinking: {
    supported: true,
    defaultEffort: 'high',
    levels: [
      { effort: 'low', wire: 'low' },
      { effort: 'high', wire: 'high' },
    ],
  },
  contextWindow: 64_000,
  maxOutputTokens: 4096,
  templateModelId: null,
  catalogVersion: null,
  configVersion: 3,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const connection: ConnectionRecord = {
  id: 'c1',
  providerId: 'p1',
  userId: 'u1',
  displayName: 'Work key',
  authMethod: 'api_key',
  status: 'active',
  modelAllowList: null,
  cloudConfig: {},
  identitySummary: 'API key',
  credentialVersion: 1,
  expiresAt: null,
  lastVerifiedAt: null,
  disconnectedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

function makeSecrets(
  open: (value: string, version: number) => string,
): ModelSecrets {
  return {
    configured: () => true,
    keyVersion: () => 1,
    seal: () => ({
      cipher: Buffer.from('c'),
      iv: Buffer.from('i'),
      tag: Buffer.from('t'),
    }),
    open: (sealed: { cipher: Buffer }, version: number) =>
      open(sealed.cipher.toString(), version),
  };
}

function makeService(options: {
  selection?: SelectionRecord | null;
  model?: ModelRecord | null;
  provider?: ProviderRecord | null;
  connection?: ConnectionRecord | null;
  credential?: CredentialRecord | null;
  operatorConfigured?: boolean;
  operatorProtocol?: 'openai-completions' | 'anthropic-messages';
  openThrows?: boolean;
}) {
  const selection = options.selection === undefined ? null : options.selection;
  const connection =
    options.connection === undefined ? connectionDefault() : options.connection;
  const credential =
    options.credential === undefined
      ? ({
          connectionId: 'c1',
          userId: 'u1',
          sealed: {
            cipher: Buffer.from(
              JSON.stringify({
                apiKey: 'sk-user',
                headers: { 'X-Tenant': 'abc' },
              }),
            ),
            iv: Buffer.from('iv'),
            tag: Buffer.from('tag'),
          },
          kind: 'api_key',
          tokenType: null,
          scopes: [],
          keyVersion: 1,
          version: 4,
          expiresAt: null,
          refreshedAt: null,
          revokedAt: null,
          updatedAt: new Date(0),
        } satisfies CredentialRecord)
      : options.credential;
  function connectionDefault(): ConnectionRecord {
    return connection1;
  }
  const vault = new CredentialVault(
    makeSecrets((_value, _version) => {
      if (options.openThrows === true) throw new Error('tampered');
      return JSON.stringify({
        apiKey: 'sk-user',
        headers: { 'X-Tenant': 'abc' },
      });
    }),
  );
  const operatorProtocol =
    options.operatorProtocol ?? ('openai-completions' as const);
  const llmRuntime = {
    resolveRoleBinding: () => ({
      configured: options.operatorConfigured === true,
      protocol: options.operatorConfigured === true ? operatorProtocol : null,
      apiKey: options.operatorConfigured === true ? 'sk-op' : null,
      baseUrl:
        options.operatorConfigured === true
          ? operatorProtocol === 'anthropic-messages'
            ? 'https://api.anthropic.com'
            : 'https://operator.example/v1'
          : null,
      model:
        options.operatorConfigured === true
          ? operatorProtocol === 'anthropic-messages'
            ? 'claude-sonnet'
            : 'op-model'
          : null,
      thinking: 'disabled' as const,
    }),
    createChatModel: vi.fn(() => ({ marker: 'operator-model' })),
  } as unknown as LlmRuntimeService;
  const service = new ModelExecutionService(
    { findByUser: () => Promise.resolve(selection) } as never,
    {
      findOwned: () =>
        Promise.resolve(options.model === undefined ? model : options.model),
    } as never,
    {
      findOwned: () =>
        Promise.resolve(
          options.provider === undefined ? provider : options.provider,
        ),
    } as never,
    {
      listByProvider: () =>
        Promise.resolve(connection == null ? [] : [connection]),
    } as never,
    {
      readByConnection: () => Promise.resolve(credential),
    } as never,
    vault,
    llmRuntime,
  );
  return { service, llmRuntime };
}

const connection1: ConnectionRecord = connection;

describe('ModelExecutionService', () => {
  it('follows the deployment default when no user model is selected', async () => {
    const { service } = makeService({ operatorConfigured: true });
    const resolved = await service.resolveTurnModel('u1');
    expect(resolved.unavailable).toBeNull();
    expect(resolved.binding?.source).toBe('operator');
    expect(resolved.binding?.protocol).toBe('openai-completions');
    expect(resolved.binding?.wireModelId).toBe('op-model');
    expect(resolved.generatedBy).toEqual({
      providerName: '部署默认',
      modelId: 'op-model',
      modelName: 'op-model',
      reasoningEffort: null,
    });
    expect(resolved.info.usable).toBe(true);
  });

  it('carries a non-OpenAI operator protocol onto the binding', async () => {
    const { service } = makeService({
      operatorConfigured: true,
      operatorProtocol: 'anthropic-messages',
    });
    const resolved = await service.resolveTurnModel('u1');
    expect(resolved.binding?.protocol).toBe('anthropic-messages');
    expect(resolved.binding?.wireModelId).toBe('claude-sonnet');
  });

  it('reports not_configured when neither user model nor operator default exists', async () => {
    const { service } = makeService({ operatorConfigured: false });
    const resolved = await service.resolveTurnModel('u1');
    expect(resolved.binding).toBeNull();
    expect(resolved.unavailable?.reason).toBe('not_configured');
    expect(resolved.info.usable).toBe(false);
  });

  it('resolves a user api_key binding with effective effort and immutable config versions', async () => {
    const { service } = makeService({
      selection: {
        userId: 'u1',
        modelId: 'm1',
        reasoningEffort: 'low',
        configVersion: 1,
        updatedAt: new Date(0),
      },
    });
    const resolved = await service.resolveTurnModel('u1');
    expect(resolved.unavailable).toBeNull();
    expect(resolved.binding).toMatchObject({
      source: 'user',
      providerName: 'My gateway',
      wireModelId: 'deepseek-chat',
      modelName: 'DeepSeek Chat',
      reasoningEffort: 'low',
      apiKey: 'sk-user',
      headers: { 'X-Tenant': 'abc' },
      configVersion: 'p2:m3:c1:v4:low',
    });
    expect(resolved.binding?.bindingKey).toContain(':low');
    expect(resolved.generatedBy).toEqual({
      providerName: 'My gateway',
      modelId: 'deepseek-chat',
      modelName: 'DeepSeek Chat',
      reasoningEffort: 'low',
    });
  });

  it('uses the model default effort when selection effort is null', async () => {
    const { service } = makeService({
      selection: {
        userId: 'u1',
        modelId: 'm1',
        reasoningEffort: null,
        configVersion: 1,
        updatedAt: new Date(0),
      },
    });
    const resolved = await service.resolveTurnModel('u1');
    expect(resolved.binding?.reasoningEffort).toBe('high');
  });

  it('returns unavailable for OAuth/cloud connections instead of falling back to operator', async () => {
    const { service, llmRuntime } = makeService({
      operatorConfigured: true,
      selection: {
        userId: 'u1',
        modelId: 'm1',
        reasoningEffort: null,
        configVersion: 1,
        updatedAt: new Date(0),
      },
      connection: { ...connection1, authMethod: 'oauth' },
    });
    const resolved = await service.resolveTurnModel('u1');
    expect(resolved.binding).toBeNull();
    expect(resolved.unavailable?.reason).toBe('auth_unavailable');
    expect(llmRuntime.createChatModel).not.toHaveBeenCalled();
  });

  it('does not fall back when the credential is missing or tampered', async () => {
    const selection = {
      userId: 'u1',
      modelId: 'm1',
      reasoningEffort: null,
      configVersion: 1,
      updatedAt: new Date(0),
    };
    const missing = makeService({
      operatorConfigured: true,
      selection,
      credential: null,
    });
    expect(
      (await missing.service.resolveTurnModel('u1')).unavailable?.reason,
    ).toBe('credential_missing');
    const tampered = makeService({
      operatorConfigured: true,
      selection,
      openThrows: true,
    });
    expect(
      (await tampered.service.resolveTurnModel('u1')).unavailable?.reason,
    ).toBe('credential_invalid');
  });

  it('refuses a selected effort the model no longer declares', async () => {
    const { service } = makeService({
      operatorConfigured: true,
      selection: {
        userId: 'u1',
        modelId: 'm1',
        reasoningEffort: 'max',
        configVersion: 1,
        updatedAt: new Date(0),
      },
    });
    const resolved = await service.resolveTurnModel('u1');
    expect(resolved.binding).toBeNull();
    expect(resolved.unavailable?.reason).toBe('reasoning_unsupported');
  });

  it('rejects connections disconnected or outside the allow-list', async () => {
    const selection = {
      userId: 'u1',
      modelId: 'm1',
      reasoningEffort: null,
      configVersion: 1,
      updatedAt: new Date(0),
    };
    const disconnected = makeService({
      selection,
      connection: { ...connection1, status: 'disconnected' },
    });
    expect(
      (await disconnected.service.resolveTurnModel('u1')).unavailable?.reason,
    ).toBe('connection_disconnected');
    const restricted = makeService({
      selection,
      connection: { ...connection1, modelAllowList: ['other-model'] },
    });
    expect(
      (await restricted.service.resolveTurnModel('u1')).unavailable?.reason,
    ).toBe('connection_missing');
  });
});
