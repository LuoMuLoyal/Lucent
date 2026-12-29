import type { DeepMocked } from '../../../common/types/deep-mocked.js';
import { UserStatus } from '../../../common/contracts/prisma.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../common/result/index.js';
import { AuthAccountRepository } from './account.repository.js';
import type { PrismaService } from '../../../prisma/index.js';

async function inspectResult<T>(
  result: ResultAsync<T, DomainFailure>,
): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

function buildUserCollection() {
  const collection = {
    where: vi.fn(),
    updateFirst: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  return collection;
}

describe('AuthAccountRepository', () => {
  let repository: AuthAccountRepository;
  let userCollection: ReturnType<typeof buildUserCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    userCollection = buildUserCollection();
    prisma = {
      orm: { User: userCollection },
    } as unknown as DeepMocked<PrismaService>;
    repository = new AuthAccountRepository(prisma);
  });

  describe('softDeleteUser', () => {
    it('updates user with deletedAt and deleted status', async () => {
      const deletedAt = new Date('2026-07-10T12:00:00.000Z');
      userCollection.updateFirst.mockResolvedValue({ id: 'user-1' });
      const result = await inspectResult(
        repository.softDeleteUser('user-1', deletedAt),
      );

      expect(userCollection.where).toHaveBeenCalledWith({ id: 'user-1' });
      expect(userCollection.updateFirst).toHaveBeenCalledWith({
        deletedAt,
        status: UserStatus.deleted,
      });
      expect(result).toMatchObject({ ok: true, value: undefined });
    });

    it('maps a missing user to RESOURCE_NOT_FOUND', async () => {
      userCollection.updateFirst.mockResolvedValue(null);

      const result = await inspectResult(
        repository.softDeleteUser('missing-user', new Date()),
      );

      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
      });
    });

    it('rethrows an unknown database error', async () => {
      const error = new Error('connection lost');
      userCollection.updateFirst.mockRejectedValue(error);

      await expect(
        repository.softDeleteUser('user-1', new Date()).match(
          () => undefined,
          () => undefined,
        ),
      ).rejects.toBe(error);
    });
  });
});
