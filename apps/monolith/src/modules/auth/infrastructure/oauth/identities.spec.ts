import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';

import { AuthOAuthService } from './identities.js';
import { PrismaService } from '../../../../prisma/prisma.service.js';
import {
  UserStatus,
  type Account,
  type User,
} from '../../../../prisma/contract-types.js';
import {
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import type { OAuthProviderProfile } from '../../application/ports/oauth-provider.js';

// ── Fixtures ──────────────────────────────────────────────────

const mockUser: User = {
  id: 'user-1',
  email: 'test@example.com',
  isEmailVerified: true,
  nickname: 'OAuthUser',
  avatar: 'https://example.com/avatar.jpg',
  status: UserStatus.active,
  emailVerifiedAt: null,
  lastLoginAt: null,
  deletedAt: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
};

const mockAccount: Account = {
  id: 'account-1',
  userId: 'user-1',
  issuer: 'wechat_web',
  providerId: 'wechat_web',
  accountId: 'wx-openid-123',
  providerUnionId: 'wx-union-456',
  providerEmail: 'wxuser@example.com',
  providerEmailVerifiedAt: new Date(),
  rawProfile: null,
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scope: null,
  password: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
};

const wechatProfile: OAuthProviderProfile = {
  provider: 'wechat_web',
  providerUserId: 'wx-openid-123',
  unionId: 'wx-union-456',
  email: 'wxuser@example.com',
  emailVerifiedAt: new Date(),
  nickname: 'WeChat User',
  avatar: 'https://wx.qlogo.cn/avatar',
};

const googleProfile = {
  provider: 'google',
  providerUserId: 'google-sub-789',
  email: 'google@example.com',
  emailVerifiedAt: new Date(),
  nickname: 'Google User',
  avatar: 'https://lh3.googleusercontent.com/photo',
} as OAuthProviderProfile;

function uniqueConflict(): Error & { sqlState: '23505' } {
  return Object.assign(new Error('unique'), { sqlState: '23505' as const });
}

/** Folds a ResultAsync into a plain outcome so specs can assert code/value. */
function collectResult<T>(
  result: ResultAsync<T, DomainFailure>,
): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  return collection;
}

describe('AuthOAuthService', () => {
  let service: AuthOAuthService;
  let userCollection: ReturnType<typeof buildCollection>;
  let accountCollection: ReturnType<typeof buildCollection>;
  let profileCollection: ReturnType<typeof buildCollection>;
  let transaction: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    userCollection = buildCollection();
    accountCollection = buildCollection();
    profileCollection = buildCollection();
    transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        orm: {
          public: {
            User: userCollection,
            UserProfile: profileCollection,
            Account: accountCollection,
          },
        },
      }),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthOAuthService,
        {
          provide: PrismaService,
          useValue: {
            orm: {
              User: userCollection,
              Account: accountCollection,
            },
            db: { transaction },
          },
        },
      ],
    }).compile();

    service = module.get(AuthOAuthService);

    accountCollection.first.mockResolvedValue(null);
    userCollection.first.mockResolvedValue(null);
    userCollection.create.mockResolvedValue(mockUser);
    userCollection.updateFirst.mockResolvedValue(mockUser);
    accountCollection.create.mockResolvedValue(mockAccount);
    profileCollection.create.mockResolvedValue({ userId: mockUser.id });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  describe('findOrCreateOAuthUser', () => {
    it('should return existing user matched by identity', async () => {
      accountCollection.first.mockResolvedValue({
        ...mockAccount,
        user: mockUser,
      });
      userCollection.first.mockResolvedValue(mockUser);
      const outcome = await collectResult(
        service.findOrCreateOAuthUser(wechatProfile),
      );
      expect(outcome).toEqual({ ok: true, value: mockUser });
      expect(userCollection.create).not.toHaveBeenCalled();
      expect(accountCollection.create).not.toHaveBeenCalled();
    });

    it('should create new user when no identity exists', async () => {
      const outcome = await collectResult(
        service.findOrCreateOAuthUser(googleProfile),
      );
      expect(outcome.ok).toBe(true);
      expect(userCollection.create).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'google@example.com',
          nickname: 'Google User',
        }),
      );
      expect(profileCollection.create).toHaveBeenCalledWith({
        userId: 'user-1',
      });
      expect(accountCollection.create).toHaveBeenCalledWith(
        expect.objectContaining({
          providerId: 'google',
          accountId: 'google-sub-789',
          userId: 'user-1',
        }),
      );
    });

    it('should create a user without an email when the provider discloses none', async () => {
      const outcome = await collectResult(
        service.findOrCreateOAuthUser({
          ...wechatProfile,
          email: null,
          emailVerifiedAt: null,
        }),
      );

      expect(outcome.ok).toBe(true);
      const createArg = userCollection.create.mock.calls[0]?.[0] as Record<
        string,
        unknown
      >;
      expect(createArg).not.toHaveProperty('email');
      expect(createArg).toEqual(
        expect.objectContaining({ nickname: 'WeChat User' }),
      );
    });

    it('should match by unionId when providerUserId not found', async () => {
      accountCollection.first
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...mockAccount, user: mockUser });
      userCollection.first.mockResolvedValue(mockUser);
      const outcome = await collectResult(
        service.findOrCreateOAuthUser(wechatProfile),
      );
      expect(outcome).toEqual({ ok: true, value: mockUser });
      expect(accountCollection.where).toHaveBeenCalledWith({
        providerUnionId: 'wx-union-456',
      });
      expect(accountCollection.create).toHaveBeenCalled();
    });

    it('should match by email when no unionId match exists', async () => {
      userCollection.first.mockResolvedValue(mockUser);
      const outcome = await collectResult(
        service.findOrCreateOAuthUser({
          provider: 'google',
          providerUserId: 'google-sub-verified',
          email: 'verified@example.com',
          emailVerifiedAt: new Date(),
        }),
      );
      expect(outcome).toEqual({ ok: true, value: mockUser });
      expect(userCollection.where).toHaveBeenCalledWith({
        email: 'verified@example.com',
        deletedAt: null,
      });
      expect(userCollection.create).not.toHaveBeenCalled();
      expect(accountCollection.create).toHaveBeenCalled();
    });

    it('does NOT auto-link an untrusted provider even when its email is verified', async () => {
      userCollection.first.mockResolvedValue(mockUser);

      const outcome = await collectResult(
        service.findOrCreateOAuthUser({
          ...wechatProfile,
          emailVerifiedAt: new Date(),
        }),
      );

      expect(outcome.ok).toBe(true);
      expect(userCollection.create).toHaveBeenCalled();
    });

    it('should not link by email when email is unverified', async () => {
      userCollection.first.mockResolvedValue(mockUser);
      const unverifiedProfile: OAuthProviderProfile = {
        ...googleProfile,
        emailVerifiedAt: null,
      };

      const outcome = await collectResult(
        service.findOrCreateOAuthUser(unverifiedProfile),
      );

      expect(outcome.ok).toBe(true);
      expect(userCollection.first).toHaveBeenCalled();
      expect(userCollection.create).toHaveBeenCalled();
      expect(accountCollection.create).toHaveBeenCalled();
    });

    it('maps database failures to DEPENDENCY_UNAVAILABLE instead of masking them', async () => {
      const error = new Error('db connection lost');
      accountCollection.first.mockRejectedValue(error);

      const outcome = await collectResult(
        service.findOrCreateOAuthUser(wechatProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: 'DEPENDENCY_UNAVAILABLE',
          cause: error,
        }),
      });
    });

    it('should map a create race (23505) to RESOURCE_CONFLICT', async () => {
      transaction.mockRejectedValue(uniqueConflict());

      const outcome = await collectResult(
        service.findOrCreateOAuthUser(googleProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({ code: 'RESOURCE_CONFLICT' }),
      });
    });
  });

  describe('updateOAuthLoginUser', () => {
    it('should update lastLoginAt, status, nickname and avatar on OAuth login', async () => {
      const outcome = await collectResult(
        service.updateOAuthLoginUser(mockUser, wechatProfile),
      );

      expect(userCollection.where).toHaveBeenCalledWith({ id: 'user-1' });
      expect(userCollection.updateFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          lastLoginAt: expect.any(Date),
          status: UserStatus.active,
          nickname: 'WeChat User',
          avatar: 'https://wx.qlogo.cn/avatar',
        }),
      );
      expect(outcome).toEqual({ ok: true, value: mockUser });
    });

    it('should propagate a RESOURCE_NOT_FOUND update failure', async () => {
      userCollection.updateFirst.mockResolvedValue(null);

      const outcome = await collectResult(
        service.updateOAuthLoginUser(mockUser, wechatProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({ code: 'RESOURCE_NOT_FOUND' }),
      });
    });
  });

  describe('linkOAuthProfileToUser', () => {
    it('should link OAuth identity to existing user', async () => {
      const outcome = await collectResult(
        service.linkOAuthProfileToUser('user-1', wechatProfile),
      );

      expect(outcome).toEqual({ ok: true, value: undefined });
      expect(accountCollection.create).toHaveBeenCalledWith(
        expect.objectContaining({
          providerId: 'wechat_web',
          accountId: 'wx-openid-123',
          userId: 'user-1',
        }),
      );
    });

    it('should reject linking untrusted third-party providers', async () => {
      const outcome = await collectResult(
        service.linkOAuthProfileToUser('user-1', googleProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({ code: 'RESOURCE_CONFLICT' }),
      });
      expect(accountCollection.create).not.toHaveBeenCalled();
    });

    it('should reject when identity already linked to another user', async () => {
      accountCollection.first.mockResolvedValue({
        ...mockAccount,
        user: { ...mockUser, id: 'other-user' },
      });

      const outcome = await collectResult(
        service.linkOAuthProfileToUser('user-1', wechatProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({ code: 'RESOURCE_CONFLICT' }),
      });
      expect(accountCollection.create).not.toHaveBeenCalled();
    });

    it('should reject when unionId already linked to another user', async () => {
      accountCollection.first
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          ...mockAccount,
          user: { ...mockUser, id: 'other-user' },
        });

      const outcome = await collectResult(
        service.linkOAuthProfileToUser('user-1', wechatProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({ code: 'RESOURCE_CONFLICT' }),
      });
      expect(accountCollection.create).not.toHaveBeenCalled();
    });

    it('should be a no-op when the identity is already linked to the same user', async () => {
      accountCollection.first.mockResolvedValue({
        ...mockAccount,
        user: mockUser,
      });

      const outcome = await collectResult(
        service.linkOAuthProfileToUser('user-1', wechatProfile),
      );

      expect(outcome).toEqual({ ok: true, value: undefined });
      expect(accountCollection.create).not.toHaveBeenCalled();
    });

    it('should map a link race (23505) to RESOURCE_CONFLICT', async () => {
      accountCollection.create.mockRejectedValue(uniqueConflict());

      const outcome = await collectResult(
        service.linkOAuthProfileToUser('user-1', wechatProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({ code: 'RESOURCE_CONFLICT' }),
      });
    });

    it('maps database failures to DEPENDENCY_UNAVAILABLE instead of masking them', async () => {
      const error = new Error('db connection lost');
      accountCollection.first.mockRejectedValue(error);

      const outcome = await collectResult(
        service.linkOAuthProfileToUser('user-1', wechatProfile),
      );

      expect(outcome).toEqual({
        ok: false,
        error: expect.objectContaining({
          code: 'DEPENDENCY_UNAVAILABLE',
          cause: error,
        }),
      });
    });
  });
});
