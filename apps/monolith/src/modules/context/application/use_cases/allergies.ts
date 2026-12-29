import { Injectable } from '@nestjs/common';
import { UserAllergySeverity } from '../../../../common/contracts/prisma.js';
import {
  UserContextRepositoryPort,
  type UserAllergyUpdate,
} from '../ports/context-repository.js';
import { normalizeNullableText } from '../../../../common/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import { UserContextOwnership } from '../../application/use_cases/ownership.js';
import type { CreateContextAllergyDto } from '../ports/create-allergy.js';

import type { UpdateContextAllergyDto } from '../ports/update-allergy.js';

@Injectable()
export class AllergyUseCases {
  constructor(
    private readonly repository: UserContextRepositoryPort,
    private readonly ownershipService: UserContextOwnership,
  ) {}

  create(
    userId: string,
    dto: CreateContextAllergyDto,
  ): ResultAsync<void, DomainFailure> {
    return this.ownershipService.ensureActiveUserExists(userId).andThen(() =>
      this.repository.createAllergy({
        userId,
        kind: dto.kind,
        label: dto.label.trim(),
        reaction: normalizeNullableText(dto.reaction),
        severity: dto.severity ?? UserAllergySeverity.unknown,
        note: normalizeNullableText(dto.note),
        recordedAt: dto.recordedAt ? new Date(dto.recordedAt) : null,
      }),
    );
  }

  update(
    userId: string,
    allergyId: string,
    dto: UpdateContextAllergyDto,
  ): ResultAsync<void, DomainFailure> {
    return this.ownershipService
      .ensureAllergyOwnedByUser(userId, allergyId)
      .andThen(() => {
        const data: UserAllergyUpdate = {};
        if (dto.kind !== undefined) data.kind = dto.kind;
        if (dto.label !== undefined) data.label = dto.label.trim();
        if (dto.reaction !== undefined)
          data.reaction = normalizeNullableText(dto.reaction);
        if (dto.severity !== undefined) data.severity = dto.severity;
        if (dto.note !== undefined) data.note = normalizeNullableText(dto.note);
        if (dto.recordedAt !== undefined)
          data.recordedAt = dto.recordedAt ? new Date(dto.recordedAt) : null;
        if (dto.isActive !== undefined) data.isActive = dto.isActive;
        return this.repository.updateAllergy(allergyId, data);
      });
  }

  softDelete(
    userId: string,
    allergyId: string,
  ): ResultAsync<void, DomainFailure> {
    return this.ownershipService
      .ensureAllergyOwnedByUser(userId, allergyId)
      .andThen(() => this.repository.softDeleteAllergy(allergyId));
  }
}
