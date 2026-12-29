/**
 * `PrismaUsers` mapping tests.
 *
 * These assertions used to live in `user.service.spec.ts`, back when the service
 * issued the queries itself. They test **storage semantics**, not use-case
 * behaviour, so they moved here with the queries:
 *
 * - reads hide soft-deleted rows with `deletedAt: null`;
 * - a unique violation surfaces as `RESOURCE_CONFLICT` rather than escaping
 *   as an unhandled error — concurrent same-email registrations rely on that;
 * - any other database error is re-thrown unchanged so it reaches the global
 *   filter with its original shape;
 * - `softDelete` always writes the `status`/`deletedAt` pair together.
 */
import { UserStatus } from '../../../../common/contracts/prisma.js';
import { PrismaUsers } from './users.js';
import type { PrismaService } from '../../../../prisma/index.js';

const mockUser = {
  id: 'user-uuid-1',
  email: 'test@example.com',
  status: UserStatus.active,
  deletedAt: null,
};

function buildCollection() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  return collection;
}

describe('PrismaUsers', () => {
  let users: PrismaUsers;
  let userCollection: ReturnType<typeof buildCollection>;
  let profileCollection: ReturnType<typeof buildCollection>;
  let prisma: PrismaService;

  beforeEach(() => {
    userCollection = buildCollection();
    profileCollection = buildCollection();
    prisma = {
      orm: { User: userCollection },
      db: {
        transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            orm: {
              public: {
                User: userCollection,
                UserProfile: profileCollection,
              },
            },
          }),
        ),
      },
    } as unknown as PrismaService;
    users = new PrismaUsers(prisma);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads through the nonDeleted scope by id', async () => {
    userCollection.first.mockResolvedValue(mockUser);

    await expect(users.findById('user-uuid-1')).resolves.toEqual(mockUser);
    expect(userCollection.where).toHaveBeenCalledWith({
      id: 'user-uuid-1',
      deletedAt: null,
    });
  });

  it('reads through the nonDeleted scope by email', async () => {
    userCollection.first.mockResolvedValue(mockUser);

    await users.findByEmail('test@example.com');

    expect(userCollection.where).toHaveBeenCalledWith({
      email: 'test@example.com',
      deletedAt: null,
    });
  });

  it('backfills an empty profile when create omits one', async () => {
    userCollection.create.mockResolvedValue(mockUser);
    profileCollection.create.mockResolvedValue({});

    await users.create({ email: 'test@example.com' });

    expect(userCollection.create).toHaveBeenCalledWith({
      email: 'test@example.com',
    });
    expect(profileCollection.create).toHaveBeenCalledWith({
      userId: mockUser.id,
    });
  });

  it('preserves an explicitly provided profile relation', async () => {
    userCollection.create.mockResolvedValue(mockUser);
    profileCollection.create.mockResolvedValue({});

    await users.create({
      email: 'test@example.com',
      profile: { locale: 'zh-CN' },
    });

    expect(profileCollection.create).toHaveBeenCalledWith({
      userId: mockUser.id,
      locale: 'zh-CN',
    });
  });

  it('maps a 23505 unique violation to RESOURCE_CONFLICT', async () => {
    const error = Object.assign(new Error('unique'), { sqlState: '23505' });
    userCollection.create.mockRejectedValue(error);

    const result = await users.create({ email: 'duplicate@example.com' });

    result.match(
      () => {
        throw new Error('expected a failure');
      },
      (failure) => {
        expect(failure).toMatchObject({
          kind: 'conflict',
          code: 'RESOURCE_CONFLICT',
        });
      },
    );
  });

  it('rethrows an unknown database error unchanged', async () => {
    const error = new Error('connection reset');
    userCollection.create.mockRejectedValue(error);

    await expect(users.create({ email: 'x@example.com' })).rejects.toBe(error);
  });

  it('writes status and deletedAt together on soft delete', async () => {
    userCollection.updateFirst.mockResolvedValue(mockUser);
    const at = new Date('2026-10-25T00:00:00Z');

    await users.softDelete('user-uuid-1', at);

    expect(userCollection.where).toHaveBeenCalledWith({ id: 'user-uuid-1' });
    expect(userCollection.updateFirst).toHaveBeenCalledWith({
      status: UserStatus.deleted,
      deletedAt: at,
    });
  });

  it('reports the status of a non-deleted user only', async () => {
    userCollection.first.mockResolvedValue({ status: UserStatus.active });

    await expect(users.findStatus('user-uuid-1')).resolves.toEqual({
      status: UserStatus.active,
    });
    expect(userCollection.where).toHaveBeenCalledWith({ id: 'user-uuid-1' });
    expect(userCollection.select).toHaveBeenCalledWith('status');
  });
});
