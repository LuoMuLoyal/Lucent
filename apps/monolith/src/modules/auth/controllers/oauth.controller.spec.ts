import { Test, type TestingModule } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import { OAuthController } from './oauth.controller.js';
import { AuthOAuthFacadeService } from '../application/services/oauth-facade.js';
import {
  createDomainFailure,
  errAsync,
  okAsync,
} from '../../../common/result/index.js';

const mockRequest = {
  headers: { 'user-agent': 'test-agent' },
  ip: '127.0.0.1',
  raw: { socket: { remoteAddress: '127.0.0.1' } },
} as unknown as FastifyRequest;

const mockAuthResult = {
  user: {
    id: 'user-1',
    email: 'test@example.com',
    nickname: 'TestUser',
    avatar: null,
    emailVerifiedAt: null,
    isEmailVerified: true,
    status: 'active',
    lastLoginAt: null,
    deletedAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  },
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  accessTokenExpiresAt: '2026-07-11T00:00:00Z',
  refreshTokenExpiresAt: '2026-07-18T00:00:00Z',
};

const stateInvalidFailure = createDomainFailure({
  kind: 'authentication',
  code: 'AUTH_OAUTH_STATE_INVALID',
});

describe('OAuthController', () => {
  let controller: OAuthController;
  let oauthFacade: vi.Mocked<AuthOAuthFacadeService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OAuthController],
      providers: [
        {
          provide: AuthOAuthFacadeService,
          useValue: {
            listProviders: vi.fn(),
            createAuthorizeUrl: vi.fn(),
            loginWithOAuth: vi.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get(OAuthController);
    oauthFacade = module.get(AuthOAuthFacadeService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns configured providers from GET /auth/providers', () => {
    oauthFacade.listProviders.mockReturnValue([
      { id: 'logto', kind: 'oauth' },
      { id: 'pocket-id', kind: 'passkey' },
    ]);

    expect(controller.listAuthProviders()).toEqual({
      providers: [
        { id: 'logto', kind: 'oauth' },
        { id: 'pocket-id', kind: 'passkey' },
      ],
    });
  });

  it('returns the authorize URL resource', async () => {
    oauthFacade.createAuthorizeUrl.mockReturnValue(
      okAsync({
        authorizeUrl: 'https://auth.example.com/authorize',
        state: 'state-123',
        expiresIn: 300,
      }),
    );

    const result = await controller.createOAuthAuthorizeUrl('logto', {
      callbackUri: 'https://app.example.com/login/oauth/logto',
    });

    expect(result).toHaveProperty('authorizeUrl');
    expect(oauthFacade.createAuthorizeUrl).toHaveBeenCalledWith('logto', {
      callbackUri: 'https://app.example.com/login/oauth/logto',
    });
  });

  it('returns an auth resource from the callback and folds failures', async () => {
    oauthFacade.loginWithOAuth.mockReturnValue(
      okAsync(mockAuthResult as never),
    );

    const result = await controller.loginWithOAuth(
      'logto',
      { code: 'code-1', state: 'state-123' },
      mockRequest,
    );

    expect(result).toHaveProperty('user');
    expect(oauthFacade.loginWithOAuth).toHaveBeenCalled();

    oauthFacade.loginWithOAuth.mockReturnValue(errAsync(stateInvalidFailure));
    await expect(
      controller.loginWithOAuth(
        'logto',
        { code: 'x', state: 'bad' },
        mockRequest,
      ),
    ).rejects.toMatchObject({ failure: stateInvalidFailure });
  });
});
