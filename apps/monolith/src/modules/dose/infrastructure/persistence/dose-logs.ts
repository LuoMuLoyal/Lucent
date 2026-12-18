/**
 * Prisma implementation of `DoseLogs` and `DoseLogFacts`.
 *
 * ## Both ports, one class
 *
 * The write-side repository and the cross-context reader answer questions about
 * the same table. Splitting them into two adapters would mean two places to keep
 * the "not deleted" predicate correct; one class keeps that predicate in a single
 * spot.
 *
 * ## Prisma types stop here
 *
 * The domain ports speak `DoseLogRecord` / `NewDoseLog` / `DoseLogPatch`, never
 * `Prisma.UserDoseLog*`. Mapping happens in `toRecord`.
 *
 * ## Errors
 *
 * Mapped storage outcomes (P2002 -> conflict, P2025 -> not found) reject with a
 * `DomainFailureException` carrying the failure; the use cases unwrap it back into
 * their Result channel. Anything else propagates untouched so a connection loss
 * never becomes a 4xx.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type DoseLogStatus } from '#generated/prisma/client.js';

import { PrismaService } from '../../../../prisma/index.js';
import { mapPrismaKnownRequestError } from '../../../../common/helpers/prisma/prisma-result.utils.js';
import { nonDeleted } from '../../../../common/index.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { DoseLogExportReaderPort } from '../../application/ports/dose-log-export.js';
import type { DoseLogFact } from '../../domain/dose-log/dose-log-facts.js';
import { DoseLogEntryReaderPort } from '../../domain/dose-log/dose-log-facts.js';
import type {
  DoseLogPatch,
  DoseLogRecord,
  NewDoseLog,
  OwnedCurrentMedicine,
  ReminderSchedule,
} from '../../domain/dose-log/dose-logs.js';
import { DoseLogs } from '../../domain/dose-log/dose-logs.js';

/**
 * Hard upper bound on facts returned by the reader port. Prevents unbounded
 * context queries from slowing the AI pipeline as user data grows.
 * (ADR-0009 reader ports; architecture review #15)
 */
const MAX_READER_FACTS = 500;

/**
 * Name of the partial unique index that guards one slot.
 *
 * Created by migration `20261124120000_add_dose_log_slot_uniq` (where it was
 * still named after the long module name) and renamed to this short name by
 * `20261124150000_rename_tables_to_short_module_names`. A literal here is
 * deliberate: P2002 does not distinguish constraints structurally, and the
 * alternative — treating *every* P2002 as "slot taken" — would turn an
 * unrelated conflict into a silent overwrite.
 *
 * Exported so the spec can assert it against the migration text rather than
 * restating it (a restated literal stays green even after one side drifts).
 */
export const DOSE_LOG_SLOT_INDEX = 'dose_logs_slot_uniq';

/**
 * Whether a write failed because another row already owns the slot.
 *
 * Prisma surfaces the violated constraints in `meta.target`; that field is a
 * string on some providers and an array on Postgres, so both shapes are read.
 *
 * ## Why this is structural rather than `instanceof`
 *
 * Prisma is loaded through more than one module identity in this repo (the
 * generated client and the runtime client are separate packages), so
 * `instanceof Prisma.PrismaClientKnownRequestError` can be false for an error
 * Prisma itself threw. The shape it needs — `code === 'P2002'` plus a target —
 * is stable across both.
 */
function isSlotConflict(error: unknown): boolean {
  if (error == null || typeof error !== 'object') return false;
  const candidate = error as {
    code?: unknown;
    meta?: unknown;
    message?: unknown;
  };
  if (candidate.code !== 'P2002') return false;

  const target = (candidate.meta as { target?: unknown } | undefined)?.target;
  if (typeof target === 'string') return target.includes(DOSE_LOG_SLOT_INDEX);
  if (Array.isArray(target)) {
    return target.some(
      (entry) =>
        typeof entry === 'string' && entry.includes(DOSE_LOG_SLOT_INDEX),
    );
  }
  // Postgres can omit `target`; the constraint name then only appears in the
  // message. Fall back to it rather than losing the race silently.
  return (
    typeof candidate.message === 'string' &&
    candidate.message.includes(DOSE_LOG_SLOT_INDEX)
  );
}

const doseLogFactSelect = {
  currentMedicineId: true,
  reminderId: true,
  status: true,
  scheduledTime: true,
  scheduledFor: true,
} satisfies Prisma.UserDoseLogSelect;

@Injectable()
export class PrismaDoseLogs
  extends DoseLogs
  implements DoseLogEntryReaderPort, DoseLogExportReaderPort
{
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listAllForExport(userId: string): Promise<DoseLogRecord[]> {
    const rows = await this.prisma.userDoseLog.findMany({
      where: { userId, ...nonDeleted },
      orderBy: [
        { scheduledFor: 'asc' },
        { scheduledTime: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
    });
    return rows.map(toRecord);
  }

  private readonly logger = new Logger(PrismaDoseLogs.name);

  async listByDate(
    userId: string,
    date: Date,
    pagination: { page: number; pageSize: number },
  ): Promise<{ items: DoseLogRecord[]; total: number }> {
    const where: Prisma.UserDoseLogWhereInput = {
      userId,
      scheduledFor: date,
      ...nonDeleted,
    };
    const [items, total] = await Promise.all([
      this.prisma.userDoseLog.findMany({
        where,
        orderBy: [{ scheduledTime: 'asc' }, { createdAt: 'desc' }],
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
      }),
      this.prisma.userDoseLog.count({ where }),
    ]);
    return { items: items.map(toRecord), total };
  }

  async findBySlot(
    userId: string,
    slot: {
      reminderId: string;
      scheduledFor: Date;
      scheduledTime: string | null;
    },
  ): Promise<DoseLogRecord | null> {
    const row = await this.prisma.userDoseLog.findFirst({
      where: {
        userId,
        reminderId: slot.reminderId,
        scheduledFor: slot.scheduledFor,
        scheduledTime: slot.scheduledTime,
        ...nonDeleted,
      },
      orderBy: [{ updatedAt: 'desc' }],
    });
    return row === null ? null : toRecord(row);
  }

  async findOwned(
    userId: string,
    id: string,
  ): Promise<{ userId: string; scheduledFor: Date } | null> {
    return await this.prisma.userDoseLog.findFirst({
      where: { id, userId, ...nonDeleted },
      select: { userId: true, scheduledFor: true },
    });
  }

  async create(input: NewDoseLog): Promise<DoseLogRecord> {
    return await this.lift(this.insertRaw(input));
  }

  /**
   * The insert itself, mapped to a record but **not** error-mapped.
   *
   * Split out so `createOrUpdateOnSlot` can inspect the raw Prisma error (it
   * needs the constraint name) while `create` still gets the mapped form.
   */
  private async insertRaw(input: NewDoseLog): Promise<DoseLogRecord> {
    const row = await this.prisma.userDoseLog.create({
      data: {
        userId: input.userId,
        currentMedicineId: input.currentMedicineId,
        reminderId: input.reminderId,
        status: input.status as DoseLogStatus,
        scheduledFor: input.scheduledFor,
        scheduledTime: input.scheduledTime,
        takenAt: input.takenAt,
        doseText: input.doseText,
        note: input.note,
        healthEventId: input.healthEventId,
      },
    });
    return toRecord(row);
  }

  /**
   * Insert, or update the live row that already owns the slot.
   *
   * ## Why not Prisma `upsert`
   *
   * `upsert` needs a unique *key* Prisma knows about, and this constraint is a
   * **partial** index (`WHERE deleted_at IS NULL AND reminder_id IS NOT NULL`)
   * that Prisma's schema cannot express. Writing it as a compound `where` would
   * silently target a different set of rows than the index guards.
   *
   * So: try the insert, and let the database arbitrate. Losing the race with
   * P2002 means the slot is taken — re-read it and apply the patch. That is the
   * same outcome as the old find-then-create when no race happens, and a
   * convergent one when a race does.
   *
   * A temporary log has no slot identity, so its insert can never raise the slot
   * violation; it falls through to `create`.
   */
  async createOrUpdateOnSlot(
    input: NewDoseLog,
    patchOnConflict: DoseLogPatch,
  ): Promise<DoseLogRecord> {
    let conflict: unknown;
    try {
      return await this.insertRaw(input);
    } catch (error) {
      if (!isSlotConflict(error)) {
        // Not the slot race: rethrow in the exception form the use case expects.
        const failure = mapPrismaKnownRequestError(error);
        if (failure != null) throw new DomainFailureException(failure);
        throw error;
      }
      conflict = error;
    }

    // The slot is taken. `input.reminderId` is non-null here by construction:
    // the partial index ignores rows without one, so they cannot conflict.
    const existing = await this.findBySlot(input.userId, {
      reminderId: input.reminderId as string,
      scheduledFor: input.scheduledFor,
      scheduledTime: input.scheduledTime,
    });
    if (existing === null) {
      // The winner was soft-deleted between our insert and this read. Update is
      // impossible (there is no live row) and re-inserting could loop, so report
      // the conflict honestly instead of masking it.
      this.logger.warn(
        `Dose log slot conflict whose winning row is not live: ${
          conflict instanceof Error ? conflict.message : String(conflict)
        }`,
      );
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'conflict',
          code: 'RESOURCE_CONFLICT',
          cause: 'dose_log_slot_taken_by_deleted_row',
        }),
      );
    }
    return await this.update(existing.id, patchOnConflict);
  }

  async update(id: string, patch: DoseLogPatch): Promise<DoseLogRecord> {
    const data: Prisma.UserDoseLogUncheckedUpdateInput = {};
    if (patch.status !== undefined) data.status = patch.status as DoseLogStatus;
    if (patch.scheduledTime !== undefined) {
      data.scheduledTime = patch.scheduledTime;
    }
    if (patch.takenAt !== undefined) data.takenAt = patch.takenAt;
    if (patch.doseText !== undefined) data.doseText = patch.doseText;
    if (patch.note !== undefined) data.note = patch.note;
    if (patch.healthEventId !== undefined) {
      data.healthEventId = patch.healthEventId;
    }
    if (patch.currentMedicineId !== undefined) {
      data.currentMedicineId = patch.currentMedicineId;
    }
    if (patch.reminderId !== undefined) data.reminderId = patch.reminderId;
    const row = await this.lift(
      this.prisma.userDoseLog.update({ where: { id }, data }),
    );
    return toRecord(row);
  }

  async softDelete(id: string, at: Date): Promise<void> {
    await this.lift(
      this.prisma.userDoseLog.update({
        where: { id },
        data: { deletedAt: at },
      }),
    );
  }

  findReminder(
    userId: string,
    reminderId: string,
  ): Promise<ReminderSchedule | null> {
    return this.prisma.nonDeleted.userReminder.findFirst({
      where: { id: reminderId, userId },
      select: {
        userId: true,
        currentMedicineId: true,
        scheduledHour: true,
        scheduledMinute: true,
      },
    });
  }

  findOwnedCurrentMedicine(
    userId: string,
    currentMedicineId: string,
  ): Promise<OwnedCurrentMedicine | null> {
    return this.prisma.userCurrentMedicine.findFirst({
      where: { id: currentMedicineId, userId },
      select: { userId: true },
    });
  }

  // ── DosageLogFacts (cross-context reads, ADR-0009) ─────────────────────────

  listFactsInRange(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<DoseLogFact[]> {
    return this.prisma.userDoseLog.findMany({
      where: {
        userId,
        ...nonDeleted,
        scheduledFor: { gte: from, lte: to },
      },
      select: doseLogFactSelect,
      orderBy: [{ scheduledFor: 'asc' }],
      take: MAX_READER_FACTS,
    });
  }

  countFactsInRange(userId: string, from: Date, to: Date): Promise<number> {
    return this.prisma.userDoseLog.count({
      where: {
        userId,
        ...nonDeleted,
        scheduledFor: { gte: from, lte: to },
      },
    });
  }

  async findLatestScheduledForInRange(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<Date | null> {
    const row = await this.prisma.userDoseLog.findFirst({
      where: {
        userId,
        ...nonDeleted,
        scheduledFor: { gte: from, lte: to },
      },
      select: { scheduledFor: true },
      orderBy: [{ scheduledFor: 'desc' }],
    });
    return row?.scheduledFor ?? null;
  }

  /**
   * Runs a Prisma write, converting mapped request errors into the exception form
   * of their `DomainFailure`. Unknown errors keep their identity.
   */
  private async lift<T>(write: Promise<T>): Promise<T> {
    try {
      return await write;
    } catch (error) {
      const failure = mapPrismaKnownRequestError(error);
      if (failure != null) {
        throw new DomainFailureException(failure);
      }
      throw error;
    }
  }
}

function toRecord(row: Prisma.UserDoseLogGetPayload<object>): DoseLogRecord {
  return {
    id: row.id,
    userId: row.userId,
    healthEventId: row.healthEventId,
    currentMedicineId: row.currentMedicineId,
    reminderId: row.reminderId,
    status: row.status,
    scheduledFor: row.scheduledFor,
    scheduledTime: row.scheduledTime,
    doseText: row.doseText,
    note: row.note,
    source: row.source,
    takenAt: row.takenAt,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
