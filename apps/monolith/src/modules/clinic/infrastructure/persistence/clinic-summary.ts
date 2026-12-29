import { Injectable } from '@nestjs/common';

import {
  dateOnlyFromDbOrNull,
  dateOnlyToDbOrNull,
  PrismaService,
} from '../../../../prisma/index.js';
import {
  ClinicSummaryShareField,
  type UserClinicSummaryShare,
} from '../../../../common/contracts/prisma.js';
import {
  CLINIC_SUMMARY_SHARES,
  CLINIC_SUMMARY_SOURCES,
} from '../../application/ports/clinic-summary.js';
import type {
  ClinicSummaryShareRecord,
  ClinicSummaryShares,
  ClinicSummarySources,
} from '../../application/ports/clinic-summary.js';

const SHARE_FIELDS = new Set<string>(Object.values(ClinicSummaryShareField));

function isClinicSummaryShareField(
  value: string,
): value is ClinicSummaryShareField {
  return SHARE_FIELDS.has(value);
}

function toShareRecord(row: UserClinicSummaryShare): ClinicSummaryShareRecord {
  return {
    id: row.id,
    userId: row.userId,
    tokenHash: row.tokenHash,
    eventId: row.eventId,
    dateFrom: dateOnlyFromDbOrNull(row.dateFrom),
    dateTo: dateOnlyFromDbOrNull(row.dateTo),
    selectedFields: row.selectedFields.filter(isClinicSummaryShareField),
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    firstAccessedAt: row.firstAccessedAt,
    lastAccessedAt: row.lastAccessedAt,
    accessCount: row.accessCount,
    createdAt: row.createdAt,
  };
}

/**
 * Prisma implementation of {@link ClinicSummaryShares}.
 *
 * The accessibility predicate is inlined as SQL (`revokedAt: null`,
 * `expiresAt > at`) rather than post-filtered in JS: it must be part of
 * the `WHERE` so the atomic `updateAndCount` re-check closes the read→write race.
 * `domain/clinic-summary/share-access.ts` carries the same rule in code for
 * everything that has a row in hand; the two are kept in step by the strict
 * `>` comparison both use.
 */
@Injectable()
export class PrismaClinicSummaryShares implements ClinicSummaryShares {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    eventId: string | null;
    dateFrom: Date | null;
    dateTo: Date | null;
    selectedFields: string[];
  }): Promise<ClinicSummaryShareRecord> {
    const row = await this.prisma.orm.UserClinicSummaryShare.create({
      userId: data.userId,
      tokenHash: data.tokenHash,
      expiresAt: data.expiresAt,
      eventId: data.eventId,
      dateFrom: dateOnlyToDbOrNull(data.dateFrom),
      dateTo: dateOnlyToDbOrNull(data.dateTo),
      selectedFields: data.selectedFields.filter(isClinicSummaryShareField),
    });
    return toShareRecord(row);
  }

  async findAccessibleByTokenHash(
    tokenHash: string,
    at: Date,
  ): Promise<ClinicSummaryShareRecord | null> {
    const row = await this.prisma.orm.UserClinicSummaryShare.where({
      tokenHash,
      revokedAt: null,
    })
      .where((share) => share.expiresAt.gt(at))
      .first();
    return row == null ? null : toShareRecord(row);
  }

  async findByTokenHash(
    tokenHash: string,
  ): Promise<ClinicSummaryShareRecord | null> {
    const row = await this.prisma.orm.UserClinicSummaryShare.where({
      tokenHash,
    }).first();
    return row == null ? null : toShareRecord(row);
  }

  async recordAccess(
    shareId: string,
    at: Date,
  ): Promise<ClinicSummaryShareRecord | null> {
    // Read first so the caller can return the pre-increment row (`accessCount`
    // before the bump), then do the guarded write. `firstAccessedAt` is set
    // inside the same UPDATE's WHERE-style condition set — prisma has no
    // conditional-set syntax in `updateAndCount`, so the null check is folded into
    // the read and re-asserted by the accessibility guard on the write.
    const before = await this.prisma.orm.UserClinicSummaryShare.where({
      id: shareId,
      revokedAt: null,
    })
      .where((share) => share.expiresAt.gt(at))
      .first();
    if (before === null) {
      return null;
    }
    const count = await this.prisma.orm.UserClinicSummaryShare.where({
      id: shareId,
      revokedAt: null,
    })
      .where((share) => share.expiresAt.gt(at))
      .updateAndCount((share, { fns }) => ({
        accessCount: fns.raw`${share.accessCount} + 1`.returns('pg/int4@1'),
        lastAccessedAt: at,
        ...(before.firstAccessedAt === null ? { firstAccessedAt: at } : {}),
      }));
    if (count === 0) {
      return null;
    }
    return toShareRecord(before);
  }

  async listByUser(userId: string): Promise<ClinicSummaryShareRecord[]> {
    const rows = await this.prisma.orm.UserClinicSummaryShare.where({ userId })
      .orderBy((share) => share.createdAt.desc())
      .all();
    return rows.map(toShareRecord);
  }

  async revoke(userId: string, shareId: string, at: Date): Promise<boolean> {
    const count = await this.prisma.orm.UserClinicSummaryShare.where({
      id: shareId,
      userId,
    }).updateAndCount({ revokedAt: at });
    return count > 0;
  }
}

/**
 * Prisma implementation of {@link ClinicSummarySources}.
 *
 * Only the nickname comes from here; every health field is read through
 * IUserContextReader and daily records through
 * DailyRecordReaderPort - see the port comments for why.
 */
@Injectable()
export class PrismaClinicSummarySources implements ClinicSummarySources {
  constructor(private readonly prisma: PrismaService) {}

  async findDisplayName(userId: string): Promise<string | null> {
    const user = await this.prisma.orm.User.where({
      id: userId,
      deletedAt: null,
    })
      .select('nickname')
      .firstOrThrow();
    return user.nickname;
  }
}

/** Providers wiring both ports to their Prisma implementations. */
export const CLINIC_SUMMARY_PROVIDERS = [
  PrismaClinicSummaryShares,
  PrismaClinicSummarySources,
  { provide: CLINIC_SUMMARY_SHARES, useExisting: PrismaClinicSummaryShares },
  { provide: CLINIC_SUMMARY_SOURCES, useExisting: PrismaClinicSummarySources },
];
