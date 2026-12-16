import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelProbeService } from './probes.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import type { ConfigService } from '@nestjs/config';

function makeService(overrides?: {
  allowPrivate?: boolean;
  provider?: unknown;
  connection?: unknown;
  model?: unknown;
  resolution?: unknown;
  catalogModels?: unknown[];
}) {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const config = {
    get: (key: string) =>
      key === 'ASSISTANT_MODEL_ALLOW_PRIVATE_ENDPOINTS' &&
      overrides?.allowPrivate === true
        ? 'true'
        : undefined,
  } as unknown as ConfigService;
  const modelExecution = {
    resolveConfiguredModel: vi.fn().mockResolvedValue(
      overrides?.resolution ?? {
        ok: false,
        unavailable: {
          source: 'user',
          reason: 'auth_unavailable',
          providerName: 'Gateway',
          modelId: 'm1',
          modelName: 'Model',
        },
      },
    ),
    createChatModel: vi.fn(),
  };
  const service = new ModelProbeService(
    {
      findOwned: vi.fn().mockResolvedValue(
        overrides?.provider ?? {
          id: 'p1',
          userId: 'u1',
          templateKey: null,
          displayName: 'Gateway',
          protocol: 'openai-completions',
          baseUrl: 'https://gateway.example/v1',
          config: {},
          configVersion: 1,
          templateVersion: null,
          credentialHeaderNames: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ),
    } as never,
    {
      findOwned: vi.fn().mockResolvedValue(
        overrides?.model ?? {
          id: 'm1',
          providerId: 'p1',
          userId: 'u1',
        },
      ),
    } as never,
    {
      listByProvider: vi
        .fn()
        .mockResolvedValue(
          overrides?.connection === undefined ? [] : [overrides.connection],
        ),
      findOwned: vi.fn().mockResolvedValue(
        overrides?.connection === undefined
          ? {
              id: 'c1',
              userId: 'u1',
              authMethod: 'oauth',
            }
          : overrides.connection,
      ),
    } as never,
    { readByConnection: vi.fn().mockResolvedValue(null) } as never,
    {
      findOwnedAttempt: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    } as never,
    {
      configured: () => false,
      keyVersion: () => 1,
      seal: vi.fn(),
      open: vi.fn(),
    } as never,
    modelExecution as never,
    {
      getCatalogTemplate: () => ({
        models: overrides?.catalogModels ?? [{ id: 'a' }, { id: 'b' }],
      }),
    } as never,
    config,
  );
  return { service, fetchMock, modelExecution };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ModelProbeService', () => {
  it('discovers draft models with bounded sorted pagination and forwards the draft key only to the endpoint', async () => {
    const ids = Array.from({ length: 105 }, (_, index) => ({
      id: `model-${String(index).padStart(3, '0')}`,
    }));
    const { service, fetchMock } = makeService({ allowPrivate: true });
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: ids }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const first = await service.discoverModels({
      baseUrl: 'https://gateway.example/v1',
      protocol: 'openai-completions',
      apiKey: 'sk-draft',
    });
    expect(first.ok).toBe(true);
    expect(first.items).toHaveLength(100);
    expect(first.nextCursor).toBe('100');
    const call = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(call[0]).toBe('https://gateway.example/v1/models');
    expect((call[1].headers as Record<string, string>)['authorization']).toBe(
      'Bearer sk-draft',
    );
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: ids }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const second = await service.discoverModels({
      baseUrl: 'https://gateway.example/v1',
      protocol: 'openai-completions',
      cursor: '100',
    });
    expect(second.items).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
  });

  it('classifies auth rejection and unsupported discovery without leaking upstream body', async () => {
    const { service, fetchMock } = makeService({ allowPrivate: true });
    fetchMock.mockResolvedValue(
      new Response('secret upstream echo', { status: 401 }),
    );
    const failed = await service.discoverModels({
      baseUrl: 'https://gateway.example/v1',
      protocol: 'openai-completions',
      apiKey: 'sk-bad',
    });
    expect(failed).toMatchObject({
      supported: true,
      ok: false,
      classification: 'auth_rejected',
      items: [],
    });
    const unsupported = await service.discoverModels({
      baseUrl: 'https://gateway.example/v1',
      protocol: 'bedrock-converse-stream',
    });
    expect(unsupported).toMatchObject({
      supported: false,
      classification: 'discovery_not_supported',
    });
  });

  it('blocks private draft endpoints unless the deployment opted in', async () => {
    const { service, fetchMock } = makeService({ allowPrivate: false });
    const blocked = await service.discoverModels({
      baseUrl: 'http://127.0.0.1:11434/v1',
      protocol: 'openai-completions',
    });
    expect(blocked.classification).toBe('endpoint_blocked');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tests built-in templates locally and reports reserved cloud/OAuth auth as unavailable', async () => {
    const template = makeService({
      provider: {
        id: 'p1',
        userId: 'u1',
        templateKey: 'openai',
        displayName: 'OpenAI',
        protocol: null,
        baseUrl: 'https://api.openai.com/v1',
        config: {},
        configVersion: 1,
        templateVersion: null,
        credentialHeaderNames: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      connection: {
        id: 'c1',
        providerId: 'p1',
        userId: 'u1',
        authMethod: 'api_key',
        status: 'active',
        createdAt: new Date(),
      },
    });
    expect(await template.service.testProvider('u1', 'p1')).toEqual({
      ok: true,
      classification: 'ok',
      checked: 'catalog',
      modelCount: 2,
    });
    const cloud = makeService({
      connection: {
        id: 'c1',
        providerId: 'p1',
        userId: 'u1',
        authMethod: 'oauth',
        status: 'needs_reauth',
        createdAt: new Date(),
      },
    });
    expect((await cloud.service.testProvider('u1', 'p1')).classification).toBe(
      'auth_unavailable',
    );
  });

  it('maps configured model test to the resolver outcome and keeps OAuth reserved unavailable', async () => {
    const { service } = makeService();
    const result = await service.testConfiguredModel('u1', 'm1');
    expect(result).toMatchObject({
      ok: false,
      classification: 'auth_unavailable',
      latencyMs: 0,
    });
    expect(await service.startOAuth('u1', 'c1')).toEqual({
      available: false,
      reason: 'oauth_not_supported',
      connectionId: 'c1',
    });
    await expect(
      service.getOAuthAttempt('u1', 'missing'),
    ).rejects.toBeInstanceOf(DomainFailureException);
  });
});
