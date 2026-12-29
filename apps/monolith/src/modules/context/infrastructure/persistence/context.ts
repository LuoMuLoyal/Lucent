import { Injectable } from '@nestjs/common';
import {
  dateOnlyFromDbOrNull,
  dateOnlyToDbOrNull,
  PrismaService,
  toJsonValueOrNull,
} from '../../../../prisma/index.js';
import type {
  User,
  UserAllergy,
  UserCondition,
  UserCurrentMedicine,
  UserProfile,
} from '../../../../common/contracts/prisma.js';
import { fromPrismaResult } from '../../../../common/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import type {
  UserContextCondition,
  UserContextMedicine,
  UserContextProfile,
  UserContextRecord,
} from '../../domain/context/types.js';
import {
  UserContextRepositoryPort,
  type UserAllergyCreate,
  type UserAllergyUpdate,
  type UserConditionCreate,
  type UserConditionUpdate,
  type UserCurrentMedicineCreate,
  type UserCurrentMedicineUpdate,
  type UserProfileWrite,
} from '../../application/ports/context-repository.js';

/**
 * Prisma implementation of `UserContextRepositoryPort`.
 *
 * Stays split from the port file so `application/**` never imports Prisma
 * (D5): the port declares the shape, this class only maps.
 */
@Injectable()
export class PrismaUserContext extends UserContextRepositoryPort {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  override async findUserWithContext(
    userId: string,
  ): Promise<UserContextRecord | null> {
    const row = await this.prisma.orm.User.where({
      id: userId,
      deletedAt: null,
    })
      .include('profile')
      .include('allergies', (allergies) =>
        allergies
          .where({ isActive: true })
          .orderBy((allergy) => allergy.updatedAt.desc()),
      )
      .include('conditions', (conditions) =>
        conditions.orderBy((condition) => condition.updatedAt.desc()),
      )
      .include('currentMedicines', (medicines) =>
        medicines.orderBy((medicine) => medicine.updatedAt.desc()),
      )
      .first();
    return row == null ? null : toUserContextRecord(row);
  }

  override async findProfileByUserId(
    userId: string,
    select: { onboardingCompletedAt?: boolean; extras?: boolean },
  ) {
    const row = await this.prisma.orm.UserProfile.where({ userId })
      .select('onboardingCompletedAt', 'extras')
      .first();
    if (row == null) return null;
    return {
      ...(select.onboardingCompletedAt
        ? { onboardingCompletedAt: row.onboardingCompletedAt }
        : {}),
      ...(select.extras ? { extras: row.extras } : {}),
    };
  }

  override upsertProfile(
    where: { userId: string },
    create: UserProfileWrite,
    update: UserProfileWrite,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(
      this.prisma.orm.UserProfile.upsert({
        conflictOn: ['userId'],
        create: {
          userId: where.userId,
          ...toProfileWrite(create),
        },
        update: toProfileWrite(update),
      }),
    ).map(() => undefined);
  }

  override createAllergy(
    data: UserAllergyCreate,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(
      this.prisma.orm.UserAllergy.create({
        userId: data.userId,
        kind: data.kind,
        label: data.label,
        ...(data.reaction !== undefined ? { reaction: data.reaction } : {}),
        ...(data.severity !== undefined ? { severity: data.severity } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
        ...(data.recordedAt !== undefined
          ? { recordedAt: data.recordedAt }
          : {}),
      }),
    ).map(() => undefined);
  }

  override updateAllergy(
    id: string,
    data: UserAllergyUpdate,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(this.writeAllergy(id, data)).map(() => undefined);
  }

  override softDeleteAllergy(id: string): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(this.writeAllergy(id, { isActive: false })).map(
      () => undefined,
    );
  }

  override findAllergyById(id: string) {
    return this.prisma.orm.UserAllergy.where({ id }).select('userId').first();
  }

  override createCondition(
    data: UserConditionCreate,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(
      this.prisma.orm.UserCondition.create({
        userId: data.userId,
        label: data.label,
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.diagnosedAt !== undefined
          ? { diagnosedAt: dateOnlyToDbOrNull(data.diagnosedAt) }
          : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
      }),
    ).map(() => undefined);
  }

  override updateCondition(
    id: string,
    data: UserConditionUpdate,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(this.writeCondition(id, data)).map(() => undefined);
  }

  override softDeleteCondition(
    id: string,
    resolvedAt: Date,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(
      this.writeCondition(id, {
        status: 'resolved',
        resolvedAt,
      }),
    ).map(() => undefined);
  }

  override findConditionById(id: string) {
    return this.prisma.orm.UserCondition.where({ id }).select('userId').first();
  }

  override createCurrentMedicine(
    data: UserCurrentMedicineCreate,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(
      this.prisma.orm.UserCurrentMedicine.create({
        userId: data.userId,
        source: data.source,
        displayName: data.displayName,
        ...(data.sourceRefId !== undefined
          ? { sourceRefId: data.sourceRefId }
          : {}),
        ...(data.strengthText !== undefined
          ? { strengthText: data.strengthText }
          : {}),
        ...(data.doseText !== undefined ? { doseText: data.doseText } : {}),
        ...(data.route !== undefined ? { route: data.route } : {}),
        ...(data.startedAt !== undefined
          ? { startedAt: dateOnlyToDbOrNull(data.startedAt) }
          : {}),
        ...(data.endedAt !== undefined
          ? { endedAt: dateOnlyToDbOrNull(data.endedAt) }
          : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
      }),
    ).map(() => undefined);
  }

  override updateCurrentMedicine(
    id: string,
    data: UserCurrentMedicineUpdate,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(this.writeCurrentMedicine(id, data)).map(
      () => undefined,
    );
  }

  override softDeleteCurrentMedicine(
    id: string,
    endedAt: Date,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(
      (async () => {
        const current = await this.prisma.orm.UserCurrentMedicine.where({
          id,
        })
          .select('endedAt')
          .first();
        await this.writeCurrentMedicine(id, {
          isCurrent: false,
          endedAt:
            current?.endedAt == null
              ? endedAt
              : dateOnlyFromDbOrNull(current.endedAt),
        });
      })(),
    ).map(() => undefined);
  }

  override async findCurrentMedicineById(id: string) {
    const row = await this.prisma.orm.UserCurrentMedicine.where({ id })
      .select('userId', 'endedAt')
      .first();
    if (row == null) return null;
    return {
      userId: row.userId,
      endedAt: dateOnlyFromDbOrNull(row.endedAt),
    };
  }

  override findActiveUserById(userId: string) {
    return this.prisma.orm.User.where({ id: userId, deletedAt: null })
      .select('id')
      .first();
  }

  private async writeAllergy(id: string, data: UserAllergyUpdate) {
    const row = await this.prisma.orm.UserAllergy.where({ id }).updateFirst({
      ...(data.kind !== undefined ? { kind: data.kind } : {}),
      ...(data.label !== undefined ? { label: data.label } : {}),
      ...(data.reaction !== undefined ? { reaction: data.reaction } : {}),
      ...(data.severity !== undefined ? { severity: data.severity } : {}),
      ...(data.note !== undefined ? { note: data.note } : {}),
      ...(data.recordedAt !== undefined ? { recordedAt: data.recordedAt } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    });
    if (row == null) throw missingRow();
    return row;
  }

  private async writeCondition(
    id: string,
    data: UserConditionUpdate & { resolvedAt?: Date | null },
  ) {
    const row = await this.prisma.orm.UserCondition.where({ id }).updateFirst({
      ...(data.label !== undefined ? { label: data.label } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.diagnosedAt !== undefined
        ? { diagnosedAt: dateOnlyToDbOrNull(data.diagnosedAt) }
        : {}),
      ...(data.resolvedAt !== undefined
        ? { resolvedAt: dateOnlyToDbOrNull(data.resolvedAt) }
        : {}),
      ...(data.note !== undefined ? { note: data.note } : {}),
    });
    if (row == null) throw missingRow();
    return row;
  }

  private async writeCurrentMedicine(
    id: string,
    data: UserCurrentMedicineUpdate,
  ) {
    const row = await this.prisma.orm.UserCurrentMedicine.where({
      id,
    }).updateFirst({
      ...(data.source !== undefined ? { source: data.source } : {}),
      ...(data.sourceRefId !== undefined
        ? { sourceRefId: data.sourceRefId }
        : {}),
      ...(data.displayName !== undefined
        ? { displayName: data.displayName }
        : {}),
      ...(data.strengthText !== undefined
        ? { strengthText: data.strengthText }
        : {}),
      ...(data.doseText !== undefined ? { doseText: data.doseText } : {}),
      ...(data.route !== undefined ? { route: data.route } : {}),
      ...(data.startedAt !== undefined
        ? { startedAt: dateOnlyToDbOrNull(data.startedAt) }
        : {}),
      ...(data.endedAt !== undefined
        ? { endedAt: dateOnlyToDbOrNull(data.endedAt) }
        : {}),
      ...(data.note !== undefined ? { note: data.note } : {}),
      ...(data.isCurrent !== undefined ? { isCurrent: data.isCurrent } : {}),
    });
    if (row == null) throw missingRow();
    return row;
  }
}

function toUserContextRecord(
  row: User & {
    profile: UserProfile | null;
    allergies: UserAllergy[];
    conditions: UserCondition[];
    currentMedicines: UserCurrentMedicine[];
  },
): UserContextRecord {
  return {
    ...row,
    profile: row.profile == null ? null : toProfile(row.profile),
    conditions: row.conditions.map(toCondition),
    currentMedicines: row.currentMedicines.map(toMedicine),
  };
}

function toProfile(row: UserProfile): UserContextProfile {
  return {
    ...row,
    birthDate: dateOnlyFromDbOrNull(row.birthDate),
  };
}

function toCondition(row: UserCondition): UserContextCondition {
  return {
    ...row,
    diagnosedAt: dateOnlyFromDbOrNull(row.diagnosedAt),
    resolvedAt: dateOnlyFromDbOrNull(row.resolvedAt),
  };
}

function toMedicine(row: UserCurrentMedicine): UserContextMedicine {
  return {
    ...row,
    startedAt: dateOnlyFromDbOrNull(row.startedAt),
    endedAt: dateOnlyFromDbOrNull(row.endedAt),
  };
}

function toProfileWrite(data: UserProfileWrite) {
  return {
    ...(data.locale !== undefined ? { locale: data.locale } : {}),
    ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
    ...(data.unitSystem !== undefined ? { unitSystem: data.unitSystem } : {}),
    ...(data.birthDate !== undefined
      ? { birthDate: dateOnlyToDbOrNull(data.birthDate) }
      : {}),
    ...(data.sexAtBirth !== undefined ? { sexAtBirth: data.sexAtBirth } : {}),
    ...(data.heightCm !== undefined ? { heightCm: data.heightCm } : {}),
    ...(data.activityLevel !== undefined
      ? { activityLevel: data.activityLevel }
      : {}),
    ...(data.onboardingCompletedAt !== undefined
      ? { onboardingCompletedAt: data.onboardingCompletedAt }
      : {}),
    ...(data.extras !== undefined
      ? { extras: toJsonValueOrNull(data.extras) }
      : {}),
  };
}

function missingRow(): Error & { code: 'ORM.MUTATION_ROW_MISSING' } {
  return Object.assign(new Error('Context row is missing'), {
    code: 'ORM.MUTATION_ROW_MISSING' as const,
  });
}
