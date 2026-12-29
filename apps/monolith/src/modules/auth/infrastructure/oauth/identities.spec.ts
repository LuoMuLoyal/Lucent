import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';

import { AuthOAuthService } from './identities.js';
import { PrismaService } from '../../../../prisma/prisma.service.js';
import {
  UserStatus,
  type Account,
  type User,
} from '../../../../prisma/contract-types.js';
import type { DomainFailure } from '../../../../common/result/index.js';
import type { OidcProviderProfile } from '../../application/ports/oidc-provider.js';

const mockUser: User = {
  id: 'user-1',
  email: 'test@example.com',
  isEmailVerified: true,
  nickname: 'OIDCUser',
  avatar: null,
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
  issuer: 'logto',
  providerId: 'logto',
  accountId: 'sub-123',
  providerUnionId: null,
  providerEmail: 'user@example.com',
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

const logtoProfile: OidcProviderProfile = {
  provider: 'logto',
  providerUserId: 'sub-123',
  email: 'user@example.com',
  emailVerifiedAt: new Date(),
  nickname: 'Logto User',
  avatar: 'https://example.com/avatar.png',
};

function collect<T>(result: {
  match: <A, B>(
    ok: (value: T) => A,
    err: (error: DomainFailure) => B,
  ) => Promise<A | B>;
}): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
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
            orm: { User: userCollection, Account: accountCollection },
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

  it('returns the existing user matched by (provider, accountId)', async () => {
    accountCollection.first.mockResolvedValue({
      ...mockAccount,
      user: mockUser,
    });
    userCollection.first.mockResolvedValue(mockUser);

    const outcome = await collect(service.findOrCreateOAuthUser(logtoProfile));

    expect(outcome).toEqual({ ok: true, value: mockUser });
    expect(userCollection.create).not.toHaveBeenCalled();
    expect(accountCollection.create).not.toHaveBeenCalled();
  });

  it('creates a new user and identity when no identity or email exists', async () => {
    const outcome = await collect(service.findOrCreateOAuthUser(logtoProfile));

    expect(outcome.ok).toBe(true);
    expect(userCollection.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'user@example.com',
        nickname: 'Logto User',
      }),
    );
    expect(profileCollection.create).toHaveBeenCalledWith({
      userId: 'user-1',
    });
    expect(accountCollection.create).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'logto',
        accountId: 'sub-123',
        userId: 'user-1',
      }),
    );
  });

  it('returns AUTH_EMAIL_IN_USE instead of merging an existing account', async () => {
    userCollection.first.mockResolvedValue(mockUser);

    const outcome = await collect(service.findOrCreateOAuthUser(logtoProfile));

    expect(outcome).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'AUTH_EMAIL_IN_USE' }),
    });
    expect(userCollection.create).not.toHaveBeenCalled();
  });

  it('creates a user without an email when the provider discloses none', async () => {
    const outcome = await collect(
      service.findOrCreateOAuthUser({
        provider: 'pocket-id',
        providerUserId: 'passkey-sub',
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
  });

  it('updates lastLoginAt and profile fields on login', async () => {
    const outcome = await collect(
      service.updateOAuthLoginUser(mockUser, logtoProfile),
    );

    expect(outcome.ok).toBe(true);
    expect(userCollection.updateFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        status: UserStatus.active,
        nickname: 'Logto User',
        avatar: 'https://example.com/avatar.png',
      }),
    );
  });
});
