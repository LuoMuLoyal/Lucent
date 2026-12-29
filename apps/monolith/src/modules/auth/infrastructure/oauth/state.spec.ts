import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import type { Cache } from 'cache-manager';
import { ConfigService } from '@nestjs/config';

import { AuthOAuthStateService } from './state.js';
import type { OAuthStateEntry } from '../../types/oauth.types.js';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { RuntimeConfigService } from '../../../../config/runtime/runtime-config.service.js';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';

async function collect<T>(
  result: ResultAsync<T, DomainFailure>,
): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

describe('AuthOAuthStateService', () => {
  let service: AuthOAuthStateService;
  let cache: vi.Mocked<Cache>;
  let runtimeValues: Record<string, unknown>;
  let allowedCallbackSchemes: string[];
  let corsOrigin: string[] | false;

  beforeEach(async () => {
    Reflect.deleteProperty(process.env, EnvKey.OAUTH_STATE_TTL_MS);
    runtimeValues = {};
    allowedCallbackSchemes = [];
    corsOrigin = false;

    const mockConfigService = {
      get: vi.fn((key: string, fallback?: unknown) => {
        if (key === 'app.corsOrigin') return corsOrigin;
        if (key === 'app.oauthCallbackSchemes') return allowedCallbackSchemes;
        if (key === (EnvKey.OAUTH_STATE_TTL_MS as string)) {
          return process.env[EnvKey.OAUTH_STATE_TTL_MS] ?? '600000';
        }
        return fallback;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthOAuthStateService,
        {
          provide: CACHE_MANAGER,
          useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() },
        },
        { provide: ConfigService, useValue: mockConfigService },
        {
          provide: RuntimeConfigService,
          useValue: { getSnapshot: () => ({ values: runtimeValues }) },
        },
      ],
    }).compile();

    service = module.get(AuthOAuthStateService);
    cache = module.get(CACHE_MANAGER);
    cache.get.mockResolvedValue(null);
    cache.set.mockResolvedValue(undefined);
    cache.del.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('creates state with PKCE challenge, nonce and published TTL', async () => {
    runtimeValues[EnvKey.OAUTH_STATE_TTL_MS] = 120_000;

    const outcome = await collect(service.createState('logto'));

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.ttlSec).toBe(120);
    expect(outcome.value.codeChallenge).toBeTruthy();
    expect(outcome.value.nonce).toBeTruthy();
    expect(cache.set).toHaveBeenCalledWith(
      expect.stringContaining('auth:oauth-state:logto:'),
      expect.objectContaining({
        provider: 'logto',
        codeVerifier: expect.any(String),
        nonce: expect.any(String),
      }),
      120_000,
    );
  });

  it('stores a normalized https callback URI under a trusted origin', async () => {
    corsOrigin = ['https://app.example.com'];

    const outcome = await collect(
      service.createState(
        'pocket-id',
        'https://app.example.com/login/oauth/pocket-id?from=app',
      ),
    );

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.callbackUri).toBe(
      'https://app.example.com/login/oauth/pocket-id',
    );
  });

  it('rejects a callback path for another provider', async () => {
    corsOrigin = ['https://app.example.com'];

    const outcome = await collect(
      service.createState(
        'logto',
        'https://app.example.com/login/oauth/pocket-id',
      ),
    );

    expect(outcome.ok).toBe(false);
    expect(cache.set).not.toHaveBeenCalled();
  });

  it('accepts a whitelisted custom scheme with the provider callback path', async () => {
    allowedCallbackSchemes = ['app-scheme'];

    const outcome = await collect(
      service.createState('logto', 'app-scheme://login/oauth/logto?from=app'),
    );

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.callbackUri).toBe('app-scheme://login/oauth/logto');
  });

  it('rejects an invalid callback URI', async () => {
    const outcome = await collect(service.createState('logto', 'not-a-url'));

    expect(outcome).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    });
  });

  it('consumes the stored state once and returns verifier/nonce', async () => {
    const entry: OAuthStateEntry = {
      provider: 'logto',
      callbackUri: 'https://app.example.com/login/oauth/logto',
      codeVerifier: 'verifier-1',
      nonce: 'nonce-1',
    };
    cache.get.mockResolvedValue(entry);

    const outcome = await collect(service.consume('logto', 'state-1'));

    expect(outcome).toEqual({ ok: true, value: entry });
    expect(cache.del).toHaveBeenCalledWith(
      expect.stringContaining('auth:oauth-state:logto:'),
    );
  });

  it('rejects a missing or mismatched state entry', async () => {
    const outcome = await collect(service.consume('pocket-id', 'missing'));

    expect(outcome).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'AUTH_OAUTH_STATE_INVALID' }),
    });
  });

  it('rejects a state created for a different provider', async () => {
    cache.get.mockResolvedValue({
      provider: 'logto',
      codeVerifier: 'v',
      nonce: 'n',
    });

    const outcome = await collect(service.consume('pocket-id', 'state-1'));

    expect(outcome.ok).toBe(false);
    expect(cache.del).toHaveBeenCalled();
  });
});
