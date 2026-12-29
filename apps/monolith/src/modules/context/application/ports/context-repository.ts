/**
 * Repository port for the User Profile context's stored records.
 *
 * Exposes the read/write shapes the use cases need without leaking
 * `PrismaService` into them. Write inputs are explicit field objects so the
 * port does not name ORM create/update types.
 */

import type {
  UserAllergy,
  UserCondition,
  UserCurrentMedicine,
  UserProfile,
} from '../../../../common/contracts/prisma.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import type { UserContextRecord } from '../../domain/context/types.js';

export type UserProfileWrite = Partial<
  Pick<
    UserProfile,
    | 'locale'
    | 'timezone'
    | 'unitSystem'
    | 'sexAtBirth'
    | 'heightCm'
    | 'activityLevel'
    | 'onboardingCompletedAt'
    | 'extras'
  >
> & {
  userId?: string;
  birthDate?: Date | null;
};

export type UserAllergyCreate = Pick<UserAllergy, 'userId' | 'kind' | 'label'> &
  Partial<Pick<UserAllergy, 'reaction' | 'severity' | 'note'>> & {
    recordedAt?: Date | null;
  };

export type UserAllergyUpdate = Partial<Omit<UserAllergyCreate, 'userId'>> & {
  isActive?: boolean;
};

export type UserConditionCreate = Pick<UserCondition, 'userId' | 'label'> &
  Partial<Pick<UserCondition, 'status' | 'note'>> & {
    diagnosedAt?: Date | null;
  };

export type UserConditionUpdate = Partial<
  Pick<UserConditionCreate, 'label' | 'status' | 'note'>
> & {
  diagnosedAt?: Date | null;
};

export type UserCurrentMedicineCreate = Pick<
  UserCurrentMedicine,
  'userId' | 'source' | 'displayName'
> &
  Partial<
    Pick<
      UserCurrentMedicine,
      'sourceRefId' | 'strengthText' | 'doseText' | 'route' | 'note'
    >
  > & {
    startedAt?: Date | null;
    endedAt?: Date | null;
  };

export type UserCurrentMedicineUpdate = Partial<
  Pick<
    UserCurrentMedicineCreate,
    | 'source'
    | 'sourceRefId'
    | 'displayName'
    | 'strengthText'
    | 'doseText'
    | 'route'
    | 'note'
  >
> & {
  startedAt?: Date | null;
  endedAt?: Date | null;
  isCurrent?: boolean;
};

/**
 * Abstract port for context data access.
 *
 * Centralises all queries for user health context (profile, allergies,
 * conditions, current medicines) behind a single interface so that the write
 * services and ownership service don't depend on `PrismaService` directly.
 *
 * Write methods return `ResultAsync<T, DomainFailure>`: known unique conflicts
 * and missing rows are mapped to domain failures while unknown
 * database/connection errors are re-thrown and reach the global exception
 * filter unchanged. Reads stay `Promise<T | null>` — a missing row is a
 * legitimate value; the application service decides when absence is a failure.
 */
export abstract class UserContextRepositoryPort {
  // ── Read ────────────────────────────────────────────────────────────────

  abstract findUserWithContext(
    userId: string,
  ): Promise<UserContextRecord | null>;

  abstract findProfileByUserId(
    userId: string,
    select: { onboardingCompletedAt?: boolean; extras?: boolean },
  ): Promise<{
    onboardingCompletedAt?: Date | null;
    extras?: UserProfile['extras'];
  } | null>;

  // ── Profile ─────────────────────────────────────────────────────────────

  abstract upsertProfile(
    where: { userId: string },
    create: UserProfileWrite,
    update: UserProfileWrite,
  ): ResultAsync<void, DomainFailure>;

  // ── Allergy ─────────────────────────────────────────────────────────────

  abstract createAllergy(
    data: UserAllergyCreate,
  ): ResultAsync<void, DomainFailure>;
  abstract updateAllergy(
    id: string,
    data: UserAllergyUpdate,
  ): ResultAsync<void, DomainFailure>;
  abstract softDeleteAllergy(id: string): ResultAsync<void, DomainFailure>;

  /**
   * Looks up an allergy by id regardless of owner so the ownership service
   * can distinguish "missing" (RESOURCE_NOT_FOUND) from "owned by another
   * user" (FORBIDDEN). The caller must never return the row to the client.
   */
  abstract findAllergyById(id: string): Promise<{ userId: string } | null>;

  // ── Condition ───────────────────────────────────────────────────────────

  abstract createCondition(
    data: UserConditionCreate,
  ): ResultAsync<void, DomainFailure>;
  abstract updateCondition(
    id: string,
    data: UserConditionUpdate,
  ): ResultAsync<void, DomainFailure>;
  abstract softDeleteCondition(
    id: string,
    resolvedAt: Date,
  ): ResultAsync<void, DomainFailure>;

  /**
   * Looks up a condition by id regardless of owner so the ownership service
   * can distinguish "missing" (RESOURCE_NOT_FOUND) from "owned by another
   * user" (FORBIDDEN). The caller must never return the row to the client.
   */
  abstract findConditionById(id: string): Promise<{ userId: string } | null>;

  // ── Current Medicine ────────────────────────────────────────────────────

  abstract createCurrentMedicine(
    data: UserCurrentMedicineCreate,
  ): ResultAsync<void, DomainFailure>;
  abstract updateCurrentMedicine(
    id: string,
    data: UserCurrentMedicineUpdate,
  ): ResultAsync<void, DomainFailure>;
  abstract softDeleteCurrentMedicine(
    id: string,
    endedAt: Date,
  ): ResultAsync<void, DomainFailure>;

  /**
   * Looks up a current medicine by id regardless of owner so the ownership
   * service can distinguish "missing" (RESOURCE_NOT_FOUND) from "owned by
   * another user" (FORBIDDEN). The caller must never return the row to the
   * client.
   */
  abstract findCurrentMedicineById(
    id: string,
  ): Promise<{ userId: string; endedAt: Date | null } | null>;

  // ── User ────────────────────────────────────────────────────────────────

  abstract findActiveUserById(userId: string): Promise<{ id: string } | null>;
}
