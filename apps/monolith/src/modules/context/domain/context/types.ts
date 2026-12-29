import type {
  User,
  UserAllergy,
  UserCondition,
  UserCurrentMedicine,
  UserProfile,
} from '../../../../common/contracts/prisma.js';

export const CORE_PROFILE_FIELDS = [
  'birthDate',
  'sexAtBirth',
  'heightCm',
  'unitSystem',
] as const;

/** Dietary preference whitelist stored in extras JSONB (array, ≤5 items). */
export const DIETARY_PREFERENCE_VALUES = [
  'vegetarian',
  'vegan',
  'lowCarb',
  'lowSalt',
  'lowFat',
  'highProtein',
  'keto',
  'halal',
  'other',
] as const;

export type DietaryPreference = (typeof DIETARY_PREFERENCE_VALUES)[number];

/** Date-only columns stay `Date` after the persistence boundary conversion. */
export type UserContextProfile = Omit<UserProfile, 'birthDate'> & {
  birthDate: Date | null;
};

export type UserContextCondition = Omit<
  UserCondition,
  'diagnosedAt' | 'resolvedAt'
> & {
  diagnosedAt: Date | null;
  resolvedAt: Date | null;
};

export type UserContextMedicine = Omit<
  UserCurrentMedicine,
  'startedAt' | 'endedAt'
> & {
  startedAt: Date | null;
  endedAt: Date | null;
};

export type UserContextRecord = User & {
  profile: UserContextProfile | null;
  allergies: UserAllergy[];
  conditions: UserContextCondition[];
  currentMedicines: UserContextMedicine[];
};
