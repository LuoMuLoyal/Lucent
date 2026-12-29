import { AuthOAuthFacadeService } from './oauth-facade.js';
import { UserStatus } from '../../../../common/contracts/prisma.js';
import {
  createDomainFailure,
  errAsync,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import type { OAuthStatePort } from '../ports/oauth-services.js';
import type { OAuthIdentitiesPort } from '../ports/oauth-services.js';
import type { OAuthNotificationsPort } from '../ports/oauth-services.js';
import type { SessionTokens } from '../../application/services/session-tokens.js';
import {
  OidcProviderRegistry,
  type OidcProvider,
  type OidcProviderDescriptor,
} from '../ports/oidc-provider.js';

const mockUser = {
  id: 'user-1',
  email: 'test@example.com',
  nickname: 'TestUser',
  avatar: null,
  status: UserStatus.active,
  isEmailVerified: true,
  emailVerifiedAt: null,
  lastLoginAt: null,
  deletedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const mockTokens = {
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  accessTokenExpiresAt: '2026-07-11T00:00:00Z',
  refreshTokenExpiresAt: '2026-07-18T00:00:00Z',
};

const stateInvalidFailure = createDomainFailure({
  kind: 'authentication',
  code: 'AUTH_OAUTH_STATE_INVALID',
});

function collect<T>(
  result: ResultAsync<T, DomainFailure>,
): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

class FakeRegistry extends OidcProviderRegistry {
  constructor(
    private readonly providers: Map<string, OidcProvider>,
    private readonly descriptors: OidcProviderDescriptor[],
  ) {
    super();
  }
  list(): OidcProviderDescriptor[] {
    return this.descriptors;
  }
  get(id: 'logto' | 'pocket-id'): OidcProvider | null {
    return this.providers.get(id) ?? null;
  }
}

describe('AuthOAuthFacadeService', () => {
  let service: AuthOAuthFacadeService;
  let state: vi.Mocked<OAuthStatePort>;
  let identities: vi.Mocked<OAuthIdentitiesPort>;
  let notifications: vi.Mocked<OAuthNotificationsPort>;
  let sessionTokens: vi.Mocked<SessionTokens>;
  let logtoProvider: vi.Mocked<OidcProvider>;

  beforeEach(() => {
    logtoProvider = {
      id: 'logto',
      kind: 'oauth',
      authorizeUrl: vi
        .fn()
        .mockReturnValue(okAsync('https://auth.example.com/authorize?state=1')),
      exchangeCode: vi.fn().mockReturnValue(
        okAsync({
          provider: 'logto',
          providerUserId: 'sub-1',
          email: 'user@example.com',
        }),
      ),
    } as unknown as vi.Mocked<OidcProvider>;

    state = {
      createState: vi.fn().mockReturnValue(
        okAsync({
          state: 'state-1',
          ttlSec: 300,
          codeChallenge: 'challenge-1',
          nonce: 'nonce-1',
          callbackUri: 'https://app.example.com/login/oauth/logto',
        }),
      ),
      consume: vi.fn().mockReturnValue(
        okAsync({
          provider: 'logto',
          callbackUri: 'https://app.example.com/login/oauth/logto',
          codeVerifier: 'verifier-1',
          nonce: 'nonce-1',
        }),
      ),
    } as unknown as vi.Mocked<OAuthStatePort>;

    identities = {
      findOrCreateOAuthUser: vi.fn().mockReturnValue(okAsync(mockUser)),
      updateOAuthLoginUser: vi.fn().mockReturnValue(okAsync(mockUser)),
    } as unknown as vi.Mocked<OAuthIdentitiesPort>;

    notifications = {
      notifyOAuthLogin: vi.fn().mockResolvedValue(undefined),
    };
    sessionTokens = {
      issue: vi.fn().mockReturnValue(okAsync(mockTokens)),
    } as unknown as vi.Mocked<SessionTokens>;

    const registry = new FakeRegistry(new Map([['logto', logtoProvider]]), [
      { id: 'logto', kind: 'oauth' },
    ]);
    service = new AuthOAuthFacadeService(
      registry,
      state,
      identities,
      notifications,
      sessionTokens,
    );
  });

  it('lists configured providers', () => {
    expect(service.listProviders()).toEqual([{ id: 'logto', kind: 'oauth' }]);
  });

  it('creates an authorize URL with PKCE and nonce inputs', async () => {
    const outcome = await collect(
      service.createAuthorizeUrl('logto', {
        callbackUri: 'https://app.example.com/login/oauth/logto',
      }),
    );

    expect(outcome).toEqual({
      ok: true,
      value: {
        authorizeUrl: 'https://auth.example.com/authorize?state=1',
        state: 'state-1',
        expiresIn: 300,
        callbackUri: 'https://app.example.com/login/oauth/logto',
      },
    });
    expect(logtoProvider.authorizeUrl).toHaveBeenCalledWith({
      state: 'state-1',
      nonce: 'nonce-1',
      codeChallenge: 'challenge-1',
      callbackUri: 'https://app.example.com/login/oauth/logto',
    });
  });

  it('rejects an unknown provider id with VALIDATION_FAILED', async () => {
    const outcome = await collect(
      service.createAuthorizeUrl('unknown', undefined),
    );

    expect(outcome).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    });
  });

  it('rejects a known but unconfigured provider with AUTH_METHOD_DISABLED', async () => {
    const outcome = await collect(
      service.createAuthorizeUrl('pocket-id', undefined),
    );

    expect(outcome).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'AUTH_METHOD_DISABLED' }),
    });
  });

  it('completes login by consuming state and exchanging the code', async () => {
    const outcome = await collect(
      service.loginWithOAuth('logto', { code: 'code-1', state: 'state-1' }),
    );

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.user).toEqual(mockUser);
    expect(outcome.value.accessToken).toBe('access-token');
    expect(state.consume).toHaveBeenCalledWith('logto', 'state-1');
    expect(logtoProvider.exchangeCode).toHaveBeenCalledWith({
      code: 'code-1',
      codeVerifier: 'verifier-1',
      nonce: 'nonce-1',
      callbackUri: 'https://app.example.com/login/oauth/logto',
    });
    expect(identities.findOrCreateOAuthUser).toHaveBeenCalled();
    expect(identities.updateOAuthLoginUser).toHaveBeenCalled();
    expect(sessionTokens.issue).toHaveBeenCalled();
    expect(notifications.notifyOAuthLogin).toHaveBeenCalled();
  });

  it('propagates an invalid state failure without exchanging the code', async () => {
    state.consume.mockReturnValue(errAsync(stateInvalidFailure));

    const outcome = await collect(
      service.loginWithOAuth('logto', { code: 'code-1', state: 'bad' }),
    );

    expect(outcome).toEqual({ ok: false, error: stateInvalidFailure });
    expect(logtoProvider.exchangeCode).not.toHaveBeenCalled();
  });

  it('propagates an email conflict failure from identity provisioning', async () => {
    const conflict = createDomainFailure({
      kind: 'conflict',
      code: 'AUTH_EMAIL_IN_USE',
    });
    identities.findOrCreateOAuthUser.mockReturnValue(errAsync(conflict));

    const outcome = await collect(
      service.loginWithOAuth('logto', { code: 'code-1', state: 'state-1' }),
    );

    expect(outcome).toEqual({ ok: false, error: conflict });
    expect(sessionTokens.issue).not.toHaveBeenCalled();
  });
});
