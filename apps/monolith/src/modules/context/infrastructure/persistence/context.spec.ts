import type { DeepMocked } from '../../../../common/types/deep-mocked.js';

import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import { PrismaUserContext } from './context.js';
import type { PrismaService } from '../../../../prisma/index.js';

function uniqueConflict(): Error & { sqlState: '23505' } {
  return Object.assign(new Error('unique'), { sqlState: '23505' as const });
}

async function collectResult<T>(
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
    select: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    upsert: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  return collection;
}

describe('PrismaUserContext', () => {
  let repository: PrismaUserContext;
  let userCollection: ReturnType<typeof buildCollection>;
  let profileCollection: ReturnType<typeof buildCollection>;
  let allergyCollection: ReturnType<typeof buildCollection>;
  let conditionCollection: ReturnType<typeof buildCollection>;
  let medicineCollection: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    userCollection = buildCollection();
    profileCollection = buildCollection();
    allergyCollection = buildCollection();
    conditionCollection = buildCollection();
    medicineCollection = buildCollection();
    prisma = {
      orm: {
        User: userCollection,
        UserProfile: profileCollection,
        UserAllergy: allergyCollection,
        UserCondition: conditionCollection,
        UserCurrentMedicine: medicineCollection,
      },
    } as unknown as DeepMocked<PrismaService>;

    repository = new PrismaUserContext(prisma);
  });

  describe('findUserWithContext', () => {
    it('queries user with health context include', async () => {
      userCollection.first.mockResolvedValue({
        id: 'user-1',
        profile: null,
        allergies: [],
        conditions: [],
        currentMedicines: [],
      });

      const result = await repository.findUserWithContext('user-1');

      expect(result).toMatchObject({ id: 'user-1' });
      expect(userCollection.where).toHaveBeenCalledWith({
        id: 'user-1',
        deletedAt: null,
      });
    });

    it('returns null when not found', async () => {
      userCollection.first.mockResolvedValue(null);
      expect(await repository.findUserWithContext('missing')).toBeNull();
    });
  });

  describe('findProfileByUserId', () => {
    it('queries profile by userId with select', async () => {
      profileCollection.first.mockResolvedValue({
        onboardingCompletedAt: new Date('2026-07-01'),
        extras: null,
      });

      const result = await repository.findProfileByUserId('user-1', {
        onboardingCompletedAt: true,
      });

      expect(result).not.toBeNull();
      expect(profileCollection.where).toHaveBeenCalledWith({
        userId: 'user-1',
      });
      expect(profileCollection.select).toHaveBeenCalledWith(
        'onboardingCompletedAt',
        'extras',
      );
    });
  });

  describe('upsertProfile', () => {
    it('upserts profile with where, create, and update', async () => {
      profileCollection.upsert.mockResolvedValue(undefined);

      const result = await collectResult(
        repository.upsertProfile(
          { userId: 'user-1' },
          { userId: 'user-1', heightCm: 170 },
          { heightCm: 175 },
        ),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(profileCollection.upsert).toHaveBeenCalledWith({
        conflictOn: ['userId'],
        create: { userId: 'user-1', heightCm: 170 },
        update: { heightCm: 175 },
      });
    });

    it('maps a unique constraint violation to RESOURCE_CONFLICT', async () => {
      profileCollection.upsert.mockRejectedValue(uniqueConflict());

      const result = await collectResult(
        repository.upsertProfile(
          { userId: 'user-1' },
          { userId: 'user-1' },
          { locale: 'en' },
        ),
      );

      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
      });
    });

    it('rethrows an unknown database error', async () => {
      profileCollection.upsert.mockRejectedValue(new Error('connection lost'));

      await expect(
        repository.upsertProfile(
          { userId: 'user-1' },
          { userId: 'user-1' },
          { locale: 'en' },
        ),
      ).rejects.toThrow('connection lost');
    });
  });

  describe('createAllergy', () => {
    it('creates allergy with provided data', async () => {
      allergyCollection.create.mockResolvedValue(undefined);

      const result = await collectResult(
        repository.createAllergy({
          userId: 'user-1',
          kind: 'environment',
          label: 'pollen',
        }),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(allergyCollection.create).toHaveBeenCalledWith({
        userId: 'user-1',
        kind: 'environment',
        label: 'pollen',
      });
    });

    it('maps a unique constraint violation to RESOURCE_CONFLICT', async () => {
      allergyCollection.create.mockRejectedValue(uniqueConflict());

      const result = await collectResult(
        repository.createAllergy({
          userId: 'user-1',
          kind: 'environment',
          label: 'pollen',
        }),
      );

      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
      });
    });
  });

  describe('updateAllergy', () => {
    it('updates allergy by id', async () => {
      allergyCollection.updateFirst.mockResolvedValue({ id: 'allergy-1' });

      const result = await collectResult(
        repository.updateAllergy('allergy-1', { isActive: false }),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(allergyCollection.where).toHaveBeenCalledWith({ id: 'allergy-1' });
      expect(allergyCollection.updateFirst).toHaveBeenCalledWith({
        isActive: false,
      });
    });

    it('maps a missing row to RESOURCE_NOT_FOUND', async () => {
      allergyCollection.updateFirst.mockResolvedValue(null);

      const result = await collectResult(
        repository.updateAllergy('missing', { isActive: false }),
      );

      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
      });
    });
  });

  describe('softDeleteAllergy', () => {
    it('sets isActive to false', async () => {
      allergyCollection.updateFirst.mockResolvedValue({ id: 'allergy-1' });

      const result = await collectResult(
        repository.softDeleteAllergy('allergy-1'),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(allergyCollection.updateFirst).toHaveBeenCalledWith({
        isActive: false,
      });
    });
  });

  describe('findAllergyById', () => {
    it('queries by id and selects userId', async () => {
      allergyCollection.first.mockResolvedValue({ userId: 'user-1' });

      const result = await repository.findAllergyById('allergy-1');

      expect(result).toMatchObject({ userId: 'user-1' });
      expect(allergyCollection.where).toHaveBeenCalledWith({ id: 'allergy-1' });
      expect(allergyCollection.select).toHaveBeenCalledWith('userId');
    });
  });

  describe('createCondition', () => {
    it('creates condition with provided data', async () => {
      conditionCollection.create.mockResolvedValue(undefined);

      const result = await collectResult(
        repository.createCondition({
          userId: 'user-1',
          label: 'Hypertension',
        }),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(conditionCollection.create).toHaveBeenCalledWith({
        userId: 'user-1',
        label: 'Hypertension',
      });
    });
  });

  describe('updateCondition', () => {
    it('updates condition by id', async () => {
      conditionCollection.updateFirst.mockResolvedValue({ id: 'cond-1' });

      const result = await collectResult(
        repository.updateCondition('cond-1', { label: 'Updated' }),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(conditionCollection.updateFirst).toHaveBeenCalledWith({
        label: 'Updated',
      });
    });
  });

  describe('softDeleteCondition', () => {
    it('sets status to resolved and sets resolvedAt', async () => {
      conditionCollection.updateFirst.mockResolvedValue({ id: 'cond-1' });

      const resolvedAt = new Date('2026-07-10T00:00:00.000Z');
      const result = await collectResult(
        repository.softDeleteCondition('cond-1', resolvedAt),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(conditionCollection.updateFirst).toHaveBeenCalledWith({
        status: 'resolved',
        resolvedAt: '2026-07-10',
      });
    });
  });

  describe('findConditionById', () => {
    it('queries by id and selects userId', async () => {
      conditionCollection.first.mockResolvedValue({ userId: 'user-1' });

      const result = await repository.findConditionById('cond-1');

      expect(result).toMatchObject({ userId: 'user-1' });
      expect(conditionCollection.where).toHaveBeenCalledWith({ id: 'cond-1' });
      expect(conditionCollection.select).toHaveBeenCalledWith('userId');
    });
  });

  describe('createCurrentMedicine', () => {
    it('creates current medicine with provided data', async () => {
      medicineCollection.create.mockResolvedValue(undefined);

      const result = await collectResult(
        repository.createCurrentMedicine({
          userId: 'user-1',
          source: 'manual',
          displayName: 'Aspirin',
        }),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(medicineCollection.create).toHaveBeenCalledWith({
        userId: 'user-1',
        source: 'manual',
        displayName: 'Aspirin',
      });
    });
  });

  describe('updateCurrentMedicine', () => {
    it('updates current medicine by id', async () => {
      medicineCollection.updateFirst.mockResolvedValue({ id: 'cm-1' });

      const result = await collectResult(
        repository.updateCurrentMedicine('cm-1', { isCurrent: true }),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(medicineCollection.updateFirst).toHaveBeenCalledWith({
        isCurrent: true,
      });
    });
  });

  describe('softDeleteCurrentMedicine', () => {
    it('sets isCurrent false and preserves existing endedAt when present', async () => {
      medicineCollection.first.mockResolvedValue({ endedAt: '2026-06-01' });
      medicineCollection.updateFirst.mockResolvedValue({ id: 'cm-1' });

      const endedAt = new Date('2026-07-10T00:00:00.000Z');
      const result = await collectResult(
        repository.softDeleteCurrentMedicine('cm-1', endedAt),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(medicineCollection.updateFirst).toHaveBeenCalledWith({
        isCurrent: false,
        endedAt: '2026-06-01',
      });
    });

    it('uses provided endedAt when no existing value', async () => {
      medicineCollection.first.mockResolvedValue(null);
      medicineCollection.updateFirst.mockResolvedValue({ id: 'cm-1' });

      const endedAt = new Date('2026-07-10T00:00:00.000Z');
      const result = await collectResult(
        repository.softDeleteCurrentMedicine('cm-1', endedAt),
      );

      expect(result).toEqual({ ok: true, value: undefined });
      expect(medicineCollection.updateFirst).toHaveBeenCalledWith({
        isCurrent: false,
        endedAt: '2026-07-10',
      });
    });
  });

  describe('findCurrentMedicineById', () => {
    it('queries by id and selects userId and endedAt', async () => {
      medicineCollection.first.mockResolvedValue({
        userId: 'user-1',
        endedAt: null,
      });

      const result = await repository.findCurrentMedicineById('cm-1');

      expect(result).toMatchObject({ userId: 'user-1', endedAt: null });
      expect(medicineCollection.where).toHaveBeenCalledWith({ id: 'cm-1' });
      expect(medicineCollection.select).toHaveBeenCalledWith(
        'userId',
        'endedAt',
      );
    });
  });

  describe('findActiveUserById', () => {
    it('queries non-deleted user by id', async () => {
      userCollection.first.mockResolvedValue({ id: 'user-1' });

      const result = await repository.findActiveUserById('user-1');

      expect(result).toMatchObject({ id: 'user-1' });
      expect(userCollection.where).toHaveBeenCalledWith({
        id: 'user-1',
        deletedAt: null,
      });
    });
  });
});
