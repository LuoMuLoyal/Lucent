import { Injectable } from '@nestjs/common';

import {
  calculateAge,
  formatDateOnly,
  formatDateTime,
  parseDateOnly,
} from '../../../../common/index.js';
import type { ContextResponseData } from '../ports/context-resource.js';
import {
  CORE_PROFILE_FIELDS,
  type UserContextRecord,
} from '../../domain/context/types.js';

@Injectable()
export class UserContextMapper {
  toResponse(user: UserContextRecord): ContextResponseData {
    const rawExtras =
      (user.profile?.extras as Record<string, unknown> | null) ?? {};

    const profile = {
      birthDate: formatDateOnly(user.profile?.birthDate ?? null),
      sexAtBirth: user.profile?.sexAtBirth ?? null,
      heightCm: user.profile?.heightCm ?? null,
      weightKg:
        typeof rawExtras['weightKg'] === 'number'
          ? rawExtras['weightKg']
          : null,
      activityLevel: user.profile?.activityLevel ?? null,
      dietaryPreferences: Array.isArray(rawExtras['dietaryPreferences'])
        ? rawExtras['dietaryPreferences'].filter(
            (value): value is string => typeof value === 'string',
          )
        : null,
      locale: user.profile?.locale ?? null,
      timezone: user.profile?.timezone ?? null,
      unitSystem: user.profile?.unitSystem ?? null,
      onboardingCompletedAt: formatDateTime(
        user.profile?.onboardingCompletedAt ?? null,
      ),
      extras: user.profile?.extras ?? null,
    };

    const allergies = user.allergies.map(
      ({ userId: _userId, recordedAt, createdAt, updatedAt, ...rest }) => ({
        ...rest,
        recordedAt: formatDateTime(recordedAt),
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
      }),
    );

    const conditions = user.conditions.map(
      ({
        userId: _userId,
        diagnosedAt,
        resolvedAt,
        createdAt,
        updatedAt,
        ...rest
      }) => ({
        ...rest,
        diagnosedAt: formatDateOnly(diagnosedAt),
        resolvedAt: formatDateOnly(resolvedAt),
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
      }),
    );

    const mapMedicines = (
      rows: UserContextRecord['currentMedicines'],
    ): ContextResponseData['currentMedicines'] =>
      rows.map(
        ({
          userId: _userId,
          startedAt,
          endedAt,
          createdAt,
          updatedAt,
          ...rest
        }) => ({
          ...rest,
          startedAt: formatDateOnly(startedAt),
          endedAt: formatDateOnly(endedAt),
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
        }),
      );

    const allMedicines = mapMedicines(user.currentMedicines);
    const currentMedicines = allMedicines.filter((m) => m.isCurrent);
    const archivedMedicines = allMedicines.filter((m) => !m.isCurrent);

    return {
      summary: {
        age: user.profile?.birthDate
          ? calculateAge(user.profile.birthDate)
          : null,
        onboardingCompleted: profile.onboardingCompletedAt !== null,
        activeAllergyCount: allergies.length,
        conditionCount: conditions.length,
        currentMedicineCount: currentMedicines.length,
        missingCoreProfileFields: this.getMissingCoreProfileFields(profile),
      },
      profile,
      allergies,
      conditions,
      currentMedicines,
      archivedMedicines,
    };
  }

  dateOnlyStringToUtcDate(value: string | null): Date | null {
    return value ? parseDateOnly(value) : null;
  }

  toUtcDateOnly(date: Date): Date {
    return new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
  }

  private getMissingCoreProfileFields(profile: {
    birthDate: string | null;
    sexAtBirth: string | null;
    heightCm: number | null;
    unitSystem: string | null;
  }): string[] {
    return CORE_PROFILE_FIELDS.filter((field) => profile[field] === null);
  }
}
