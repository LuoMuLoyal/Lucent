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
 * ORM row types. Mapping happens in `toRecord`. Date-only `scheduledFor` stays
 * a `Date` after the persistence boundary conversion.
 *
 * ## Errors
 *
 * Mapped storage outcomes (unique conflict -> conflict, missing row -> not found)
 * reject with a `DomainFailureException` carrying the failure; the use cases
 * unwrap it back into their Result channel. Anything else propagates untouched
 * so a connection loss never becomes a 4xx.
 */

import { Injectable, Logger } from '@nestjs/common';

import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
} from '../../../../prisma/index.js';
import {
  DoseLogStatus,
  type UserDoseLog,
} from '../../../../common/contracts/prisma.js';
import { mapPrismaKnownRequestError } from '../../../../common/helpers/prisma/prisma-result.utils.js';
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
 * deliberate: a unique violation does not distinguish constraints structurally,
 * and the alternative — treating *every* unique conflict as "slot taken" —
 * would turn an unrelated conflict into a silent overwrite.
 *
 * Exported so the spec can assert it against the migration text rather than
 * restating it (a restated literal stays green even after one side drifts).
 */
export const DOSE_LOG_SLOT_INDEX = 'dose_logs_slot_uniq';

/**
 * Whether a write failed because another row already owns the slot.
 *
 * Dual-run still sees Prisma 7 `P2002` with `meta.target`. Prisma 8 surfaces
 * SQLSTATE `23505`; the constraint name then lives on `constraint` or in the
 * message.
 */
function isSlotConflict(error: unknown): boolean {
  if (error == null || typeof error !== 'object') return false;
  const candidate = error as {
    code?: unknown;
    sqlState?: unknown;
    constraint?: unknown;
    meta?: unknown;
    message?: unknown;
  };
  const unique = candidate.code === 'P2002' || candidate.sqlState === '23505';
  if (!unique) return false;

  if (
    typeof candidate.constraint === 'string' &&
    candidate.constraint.includes(DOSE_LOG_SLOT_INDEX)
  ) {
    return true;
  }

  const target = (candidate.meta as { target?: unknown } | undefined)?.target;
  if (typeof target === 'string') return target.includes(DOSE_LOG_SLOT_INDEX);
  if (Array.isArray(target)) {
    return target.some(
      (entry) =>
        typeof entry === 'string' && entry.includes(DOSE_LOG_SLOT_INDEX),
    );
  }
  return (
    typeof candidate.message === 'string' &&
    candidate.message.includes(DOSE_LOG_SLOT_INDEX)
  );
}

const DOSE_LOG_FACT_SELECT = [
  'currentMedicineId',
  'reminderId',
  'status',
  'scheduledTime',
  'scheduledFor',
] as const;

@Injectable()
export class PrismaDoseLogs
  extends DoseLogs
  implements DoseLogEntryReaderPort, DoseLogExportReaderPort
{
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listAllForExport(userId: string): Promise<DoseLogRecord[]> {
    const rows = await this.prisma.orm.UserDoseLog.where({
      userId,
      deletedAt: null,
    })
      .orderBy([
        (row) => row.scheduledFor.asc(),
        (row) => row.scheduledTime.asc(),
        (row) => row.createdAt.asc(),
        (row) => row.id.asc(),
      ])
      .all();
    return rows.map(toRecord);
  }

  private readonly logger = new Logger(PrismaDoseLogs.name);

  async listByDate(
    userId: string,
    date: Date,
    pagination: { page: number; pageSize: number },
  ): Promise<{ items: DoseLogRecord[]; total: number }> {
    const scheduledFor = dateOnlyToDb(date);
    const [items, counted] = await Promise.all([
      this.prisma.orm.UserDoseLog.where({
        userId,
        scheduledFor,
        deletedAt: null,
      })
        .orderBy([
          (row) => row.scheduledTime.asc(),
          (row) => row.createdAt.desc(),
        ])
        .offset((pagination.page - 1) * pagination.pageSize)
        .limit(pagination.pageSize)
        .all(),
      this.prisma.orm.UserDoseLog.where({
        userId,
        scheduledFor,
        deletedAt: null,
      }).aggregate((agg) => ({ n: agg.count() })),
    ]);
    return { items: items.map(toRecord), total: counted.n };
  }

  async findBySlot(
    userId: string,
    slot: {
      reminderId: string;
      scheduledFor: Date;
      scheduledTime: string | null;
    },
  ): Promise<DoseLogRecord | null> {
    const row = await this.prisma.orm.UserDoseLog.where({
      userId,
      reminderId: slot.reminderId,
      scheduledFor: dateOnlyToDb(slot.scheduledFor),
      scheduledTime: slot.scheduledTime,
      deletedAt: null,
    })
      .orderBy((entry) => entry.updatedAt.desc())
      .first();
    return row === null ? null : toRecord(row);
  }

  async findOwned(
    userId: string,
    id: string,
  ): Promise<{ userId: string; scheduledFor: Date } | null> {
    const row = await this.prisma.orm.UserDoseLog.where({
      id,
      userId,
      deletedAt: null,
    })
      .select('userId', 'scheduledFor')
      .first();
    if (row == null) return null;
    return {
      userId: row.userId,
      scheduledFor: dateOnlyFromDb(row.scheduledFor),
    };
  }

  async create(input: NewDoseLog): Promise<DoseLogRecord> {
    return await this.lift(this.insertRaw(input));
  }

  /**
   * The insert itself, mapped to a record but **not** error-mapped.
   *
   * Split out so `createOrUpdateOnSlot` can inspect the raw unique-conflict
   * error (it needs the constraint name) while `create` still gets the mapped
   * form.
   */
  private async insertRaw(input: NewDoseLog): Promise<DoseLogRecord> {
    const row = await this.prisma.orm.UserDoseLog.create({
      userId: input.userId,
      currentMedicineId: input.currentMedicineId,
      reminderId: input.reminderId,
      status: toDoseLogStatus(input.status),
      scheduledFor: dateOnlyToDb(input.scheduledFor),
      scheduledTime: input.scheduledTime,
      takenAt: input.takenAt,
      doseText: input.doseText,
      note: input.note,
      eventId: input.eventId,
    });
    return toRecord(row);
  }

  /**
   * Insert, or update the live row that already owns the slot.
   *
   * ## Why not Prisma `upsert`
   *
   * `upsert` needs a unique *key* the ORM knows about, and this constraint is a
   * **partial** index (`WHERE deleted_at IS NULL AND reminder_id IS NOT NULL`)
   * that the contract cannot express as a conflict target. Writing it as a
   * compound `where` would silently target a different set of rows than the
   * index guards.
   *
   * So: try the insert, and let the database arbitrate. Losing the race with a
   * unique conflict means the slot is taken — re-read it and apply the patch.
   * That is the same outcome as the old find-then-create when no race happens,
   * and a convergent one when a race does.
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
        const failure = mapPrismaKnownRequestError(error);
        if (failure != null) throw new DomainFailureException(failure);
        throw error;
      }
      conflict = error;
    }

    const existing = await this.findBySlot(input.userId, {
      reminderId: input.reminderId as string,
      scheduledFor: input.scheduledFor,
      scheduledTime: input.scheduledTime,
    });
    if (existing === null) {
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
    const row = await this.lift(
      this.prisma.orm.UserDoseLog.where({ id }).updateFirst({
        ...(patch.status !== undefined
          ? { status: toDoseLogStatus(patch.status) }
          : {}),
        ...(patch.scheduledTime !== undefined
          ? { scheduledTime: patch.scheduledTime }
          : {}),
        ...(patch.takenAt !== undefined ? { takenAt: patch.takenAt } : {}),
        ...(patch.doseText !== undefined ? { doseText: patch.doseText } : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.eventId !== undefined ? { eventId: patch.eventId } : {}),
        ...(patch.currentMedicineId !== undefined
          ? { currentMedicineId: patch.currentMedicineId }
          : {}),
        ...(patch.reminderId !== undefined
          ? { reminderId: patch.reminderId }
          : {}),
      }),
    );
    if (row == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
        }),
      );
    }
    return toRecord(row);
  }

  async softDelete(id: string, at: Date): Promise<void> {
    const row = await this.lift(
      this.prisma.orm.UserDoseLog.where({ id }).updateFirst({ deletedAt: at }),
    );
    if (row == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
        }),
      );
    }
  }

  findReminder(
    userId: string,
    reminderId: string,
  ): Promise<ReminderSchedule | null> {
    return this.prisma.orm.UserReminder.where({
      id: reminderId,
      userId,
      deletedAt: null,
    })
      .select('userId', 'currentMedicineId', 'scheduledHour', 'scheduledMinute')
      .first();
  }

  findOwnedCurrentMedicine(
    userId: string,
    currentMedicineId: string,
  ): Promise<OwnedCurrentMedicine | null> {
    return this.prisma.orm.UserCurrentMedicine.where({
      id: currentMedicineId,
      userId,
    })
      .select('userId')
      .first();
  }

  async listFactsInRange(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<DoseLogFact[]> {
    const rows = await this.prisma.orm.UserDoseLog.where({
      userId,
      deletedAt: null,
    })
      .where((row) => row.scheduledFor.gte(dateOnlyToDb(from)))
      .where((row) => row.scheduledFor.lte(dateOnlyToDb(to)))
      .select(...DOSE_LOG_FACT_SELECT)
      .orderBy((row) => row.scheduledFor.asc())
      .limit(MAX_READER_FACTS)
      .all();
    return rows.map((row) => ({
      currentMedicineId: row.currentMedicineId,
      reminderId: row.reminderId,
      status: row.status,
      scheduledTime: row.scheduledTime,
      scheduledFor: dateOnlyFromDb(row.scheduledFor),
    }));
  }

  async countFactsInRange(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<number> {
    const counted = await this.prisma.orm.UserDoseLog.where({
      userId,
      deletedAt: null,
    })
      .where((row) => row.scheduledFor.gte(dateOnlyToDb(from)))
      .where((row) => row.scheduledFor.lte(dateOnlyToDb(to)))
      .aggregate((agg) => ({ n: agg.count() }));
    return counted.n;
  }

  async findLatestScheduledForInRange(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<Date | null> {
    const row = await this.prisma.orm.UserDoseLog.where({
      userId,
      deletedAt: null,
    })
      .where((entry) => entry.scheduledFor.gte(dateOnlyToDb(from)))
      .where((entry) => entry.scheduledFor.lte(dateOnlyToDb(to)))
      .select('scheduledFor')
      .orderBy((entry) => entry.scheduledFor.desc())
      .first();
    return row == null ? null : dateOnlyFromDb(row.scheduledFor);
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

function toRecord(row: UserDoseLog): DoseLogRecord {
  return {
    id: row.id,
    userId: row.userId,
    eventId: row.eventId,
    currentMedicineId: row.currentMedicineId,
    reminderId: row.reminderId,
    status: row.status,
    scheduledFor: dateOnlyFromDb(row.scheduledFor),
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

function toDoseLogStatus(value: string): DoseLogStatus {
  if (
    value === DoseLogStatus.taken ||
    value === DoseLogStatus.skipped ||
    value === DoseLogStatus.missed ||
    value === DoseLogStatus.planned
  ) {
    return value;
  }
  throw new DomainFailureException(
    createDomainFailure({
      kind: 'internal',
      code: 'INTERNAL_ERROR',
      detail: `Unknown dose log status: ${value}`,
    }),
  );
}
