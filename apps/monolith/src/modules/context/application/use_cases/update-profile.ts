import { normalizeNullableText, now } from '../../../../common/index.js';
import { Injectable } from '@nestjs/common';
import { toJsonValue } from '../../../../common/contracts/json-value.js';
import {
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  UserContextRepositoryPort,
  type UserProfileWrite,
} from '../ports/context-repository.js';
import type { UpdateContextProfileDto } from '../ports/update-profile.js';
import { UserContextOwnership } from '../../application/use_cases/ownership.js';
import { UserContextMapper } from '../read_models/mapper.js';

interface ProfileWriteData {
  createData: UserProfileWrite;
  updateData: UserProfileWrite;
}

@Injectable()
export class UpdateProfile {
  constructor(
    private readonly repository: UserContextRepositoryPort,
    private readonly ownershipService: UserContextOwnership,
    private readonly mapperService: UserContextMapper,
  ) {}

  upsertProfile(
    userId: string,
    dto: UpdateContextProfileDto,
  ): ResultAsync<void, DomainFailure> {
    return this.ownershipService
      .ensureActiveUserExists(userId)
      .andThen(() =>
        fromPromise(this.buildWriteData(userId, dto), (error) => {
          throw error;
        }),
      )
      .andThen(({ createData, updateData }) => {
        if (Object.keys(updateData).length === 0) {
          return okAsync(undefined);
        }
        return this.repository.upsertProfile(
          { userId },
          createData,
          updateData,
        );
      });
  }

  private async buildWriteData(
    userId: string,
    dto: UpdateContextProfileDto,
  ): Promise<ProfileWriteData> {
    const updateData: UserProfileWrite = {};
    const createData: UserProfileWrite = { userId };

    if (dto.locale !== undefined) {
      const locale = normalizeNullableText(dto.locale);
      updateData.locale = locale;
      createData.locale = locale;
    }

    if (dto.timezone !== undefined) {
      const timezone = normalizeNullableText(dto.timezone);
      updateData.timezone = timezone;
      createData.timezone = timezone;
    }

    if (dto.unitSystem !== undefined) {
      updateData.unitSystem = dto.unitSystem;
      createData.unitSystem = dto.unitSystem;
    }

    if (dto.birthDate !== undefined) {
      const date = this.mapperService.dateOnlyStringToUtcDate(dto.birthDate);
      updateData.birthDate = date;
      createData.birthDate = date;
    }

    if (dto.sexAtBirth !== undefined) {
      updateData.sexAtBirth = dto.sexAtBirth;
      createData.sexAtBirth = dto.sexAtBirth;
    }

    if (dto.heightCm !== undefined) {
      updateData.heightCm = dto.heightCm;
      createData.heightCm = dto.heightCm;
    }

    if (dto.activityLevel !== undefined) {
      updateData.activityLevel = dto.activityLevel;
      createData.activityLevel = dto.activityLevel;
    }

    if (dto.onboardingCompleted !== undefined) {
      if (dto.onboardingCompleted) {
        const current = await this.repository.findProfileByUserId(userId, {
          onboardingCompletedAt: true,
        });
        if (!current?.onboardingCompletedAt) {
          const completedAt = now();
          updateData.onboardingCompletedAt = completedAt;
          createData.onboardingCompletedAt = completedAt;
        }
      } else {
        updateData.onboardingCompletedAt = null;
      }
    }

    // Merge weightKg / dietaryPreferences into extras JSONB
    if (dto.weightKg !== undefined || dto.dietaryPreferences !== undefined) {
      const existing = await this.repository.findProfileByUserId(userId, {
        extras: true,
      });
      const currentExtras = jsonObject(existing?.extras);

      if (dto.weightKg !== undefined) {
        if (dto.weightKg === null) {
          delete currentExtras['weightKg'];
        } else {
          currentExtras['weightKg'] = dto.weightKg;
        }
      }

      if (dto.dietaryPreferences !== undefined) {
        if (dto.dietaryPreferences === null) {
          delete currentExtras['dietaryPreferences'];
        } else {
          currentExtras['dietaryPreferences'] = dto.dietaryPreferences;
        }
      }

      const mergedExtras =
        Object.keys(currentExtras).length > 0
          ? toJsonValue(currentExtras)
          : null;
      updateData.extras = mergedExtras;
      createData.extras = mergedExtras;
    }

    return { createData, updateData };
  }
}

function jsonObject(value: unknown): Record<string, unknown> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    result[key] = entry;
  }
  return result;
}
