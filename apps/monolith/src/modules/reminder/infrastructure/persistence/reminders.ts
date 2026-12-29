import { Injectable } from '@nestjs/common';
import {
  dateOnlyFromDbOrNull,
  dateOnlyToDbOrNull,
  PrismaService,
  toJsonValue,
} from '../../../../prisma/index.js';
import type {
  JsonValue,
  UserReminder,
  UserReminderDelivery,
} from '../../../../common/contracts/prisma.js';
import { fromPrismaResult } from '../../../../common/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { mapPrismaKnownRequestError } from '../../../../common/helpers/prisma/prisma-result.utils.js';
import { PrismaTransactionRunner } from '../../../../common/index.js';
import {
  ReminderEntryReaderPort,
  ReminderRepositoryPort,
  type CurrentMedicineFact,
  type ReminderEntryFact,
} from '../../application/ports/reminder-repository.js';
import type {
  OwnedMedicineReminderRecord,
  ReminderCreate,
  ReminderDeliveryFilter,
  ReminderDeliveryRecord,
  ReminderEntryRecord,
  ReminderGroupUpsert,
  ReminderUpdate,
} from '../../application/ports/reminder-records.js';

/** Hard cap on facts returned by the reader port (ADR-0009). */
const MAX_READER_FACTS = 500;

const REMINDER_FACT_SELECT = [
  'id',
  'currentMedicineId',
  'scheduledHour',
  'scheduledMinute',
  'daysOfWeek',
  'startDate',
  'endDate',
  'createdAt',
] as const;

/**
 * Prisma implementation of the reminder repository + reader ports.
 *
 * Split from the port file so `application/**` never imports Prisma (D5): the
 * port declares the shapes, this class only maps them.
 */
@Injectable()
export class PrismaReminders
  extends ReminderRepositoryPort
  implements ReminderEntryReaderPort
{
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: PrismaTransactionRunner,
  ) {
    super();
  }

  async listActiveFacts(userId: string): Promise<ReminderEntryFact[]> {
    const rows = await this.prisma.orm.UserReminder.where({
      userId,
      isActive: true,
      deletedAt: null,
    })
      .select(...REMINDER_FACT_SELECT)
      .orderBy([
        (row) => row.scheduledHour.asc(),
        (row) => row.scheduledMinute.asc(),
        (row) => row.createdAt.asc(),
      ])
      .limit(MAX_READER_FACTS)
      .all();
    return rows.map((row) => ({
      id: row.id,
      currentMedicineId: row.currentMedicineId,
      scheduledHour: row.scheduledHour,
      scheduledMinute: row.scheduledMinute,
      daysOfWeek: row.daysOfWeek,
      startDate: dateOnlyFromDbOrNull(row.startDate),
      endDate: dateOnlyFromDbOrNull(row.endDate),
      createdAt: row.createdAt,
    }));
  }

  /**
   * Current medicines for the user, ordered oldest-first so a consumer's slot
   * numbering stays stable across calls.
   *
   * Only `id` and `displayName` are selected: this port exists so another
   * context can build reminder slots without reading this context's table, and
   * anything beyond identity + label would invite it to reason about medicine
   * data it does not own.
   */
  async listCurrentMedicines(userId: string): Promise<CurrentMedicineFact[]> {
    // ## Why the half-life join happens here
    //
    // `user_current_medicines` carries only `source` + `sourceRefId`; the
    // `half_life` text lives in `drugbank_drugs`, which belongs to the
    // `medicines` context. A consumer (suggestion) joining them itself
    // would be exactly the cross-context table read ADR-0024 §3 forbids, so the
    // owning context resolves it and hands back a plain fact.
    //
    // The join is deliberately narrow:
    // - only `source = drugbank` rows have a counterpart (a `cn` product or a
    //   manual entry has no DrugBank ID), and
    // - a missing row or a NULL column yields `halfLife: null`, which consumers
    //   read as "unknown" rather than "no half-life".
    const rows = await this.prisma.orm.UserCurrentMedicine.where({
      userId,
      isCurrent: true,
    })
      .select('id', 'displayName', 'source', 'sourceRefId')
      .orderBy((row) => row.createdAt.asc())
      .limit(MAX_READER_FACTS)
      .all();

    // `sourceRefId` is only a DrugBank ID when `source = 'drugbank'`; a `cn`
    // product id that happens to collide with one must not pick up its
    // half-life.
    const drugbankIds = rows
      .filter((row) => row.source === 'drugbank')
      .map((row) => row.sourceRefId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    if (drugbankIds.length === 0) {
      return rows.map((row) => ({
        id: row.id,
        displayName: row.displayName,
        halfLife: null,
      }));
    }

    const knowledges = await this.prisma.orm.DrugbankDrug.where((drug) =>
      drug.drugbankId.in(drugbankIds),
    )
      .select('drugbankId', 'halfLife')
      .all();
    const halfLifeById = new Map(
      knowledges.map((row) => [row.drugbankId, row.halfLife]),
    );

    return rows.map((row) => ({
      id: row.id,
      displayName: row.displayName,
      halfLife:
        row.source === 'drugbank' && row.sourceRefId != null
          ? (halfLifeById.get(row.sourceRefId) ?? null)
          : null,
    }));
  }

  async listReminders(
    userId: string,
    activeOnly: boolean,
  ): Promise<ReminderEntryRecord[]> {
    const query = this.prisma.orm.UserReminder.where({
      userId,
      deletedAt: null,
      ...(activeOnly ? { isActive: true } : {}),
    }).orderBy([
      (row) => row.scheduledHour.asc(),
      (row) => row.scheduledMinute.asc(),
      (row) => row.createdAt.asc(),
    ]);
    const rows = await query.all();
    return rows.map(toReminderRecord);
  }

  override createReminder(
    data: ReminderCreate,
  ): ResultAsync<ReminderEntryRecord, DomainFailure> {
    return fromPrismaResult(
      this.prisma.orm.UserReminder.create(toReminderWrite(data)).then(
        toReminderRecord,
      ),
    );
  }

  override updateReminder(
    id: string,
    data: ReminderUpdate,
  ): ResultAsync<ReminderEntryRecord, DomainFailure> {
    return fromPrismaResult(this.writeReminder(id, data));
  }

  async listDeliveries(
    filter: ReminderDeliveryFilter,
    limit: number,
  ): Promise<ReminderDeliveryRecord[]> {
    let query = this.prisma.orm.UserReminderDelivery.where({
      userId: filter.userId,
    });
    if (filter.scheduledFrom != null) {
      const from = filter.scheduledFrom;
      query = query.where((row) => row.scheduledFor.gte(from));
    }
    if (filter.scheduledTo != null) {
      const to = filter.scheduledTo;
      query = query.where((row) => row.scheduledFor.lt(to));
    }
    const rows = await query
      .orderBy([
        (row) => row.scheduledFor.desc(),
        (row) => row.createdAt.desc(),
      ])
      .limit(limit)
      .all();
    return rows.map(toDeliveryRecord);
  }

  async findOwnedReminder(
    id: string,
  ): Promise<OwnedMedicineReminderRecord | null> {
    const row = await this.prisma.orm.UserReminder.where({
      id,
      deletedAt: null,
    })
      .select('userId', 'startDate', 'endDate')
      .first();
    if (row == null) return null;
    return {
      userId: row.userId,
      startDate: dateOnlyFromDbOrNull(row.startDate),
      endDate: dateOnlyFromDbOrNull(row.endDate),
    };
  }

  override findCurrentMedicine(id: string, userId: string) {
    return this.prisma.orm.UserCurrentMedicine.where({
      id,
      userId,
      isCurrent: true,
    })
      .select('id', 'userId')
      .first();
  }

  /**
   * Goes through the shared runner so domain-event appends inside `afterWrite`
   * join this transaction (ADR-0025 E0) instead of opening their own connection.
   */
  override async upsertGroup(
    write: ReminderGroupUpsert,
    afterWrite: () => Promise<void>,
  ): Promise<ReminderEntryRecord[]> {
    try {
      return await this.transactions.transaction(async (tx) => {
        const reminders = tx.orm.public.UserReminder;
        if (write.incomingIds.length > 0) {
          const owned = await reminders
            .where({
              userId: write.userId,
              currentMedicineId: write.currentMedicineId,
              deletedAt: null,
            })
            .where((row) => row.id.in(write.incomingIds))
            .select('id')
            .all();
          if (owned.length !== write.incomingIds.length) {
            throw new DomainFailureException(
              createDomainFailure({
                kind: 'not_found',
                code: 'RESOURCE_NOT_FOUND',
              }),
            );
          }
        }

        let stale = reminders.where({
          userId: write.userId,
          currentMedicineId: write.currentMedicineId,
          deletedAt: null,
        });
        if (write.incomingIds.length > 0) {
          stale = stale.where((row) => row.id.notIn(write.incomingIds));
        }
        await stale.updateAndCount({
          deletedAt: write.deletedAt,
          isActive: false,
        });

        for (const [index, slot] of write.slots.entries()) {
          if (slot.id != null) {
            await reminders.where({ id: slot.id }).updateFirst({
              ...toGroupSharedWrite(write.shared),
              scheduledHour: slot.scheduledHour,
              scheduledMinute: slot.scheduledMinute,
            });
          } else {
            const data = write.creates[index];
            if (data !== undefined) {
              await reminders.create(toReminderWrite(data));
            }
          }
        }

        const rows = await reminders
          .where({
            userId: write.userId,
            currentMedicineId: write.currentMedicineId,
            deletedAt: null,
          })
          .orderBy([
            (row) => row.scheduledHour.asc(),
            (row) => row.scheduledMinute.asc(),
            (row) => row.createdAt.asc(),
          ])
          .all();

        await afterWrite();
        return rows.map(toReminderRecord);
      });
    } catch (error) {
      if (error instanceof DomainFailureException) {
        throw error;
      }
      const failure = mapPrismaKnownRequestError(error);
      if (failure != null) {
        throw new DomainFailureException(failure);
      }
      throw error;
    }
  }

  private async writeReminder(
    id: string,
    data: ReminderUpdate,
  ): Promise<ReminderEntryRecord> {
    const patch = toReminderPatch(data);
    if (Object.keys(patch).length === 0) {
      const existing = await this.prisma.orm.UserReminder.where({ id }).first();
      if (existing == null) {
        throw Object.assign(new Error('missing'), {
          code: 'ORM.MUTATION_ROW_MISSING',
        });
      }
      return toReminderRecord(existing);
    }
    const row = await this.prisma.orm.UserReminder.where({ id }).updateFirst(
      patch,
    );
    if (row == null) {
      throw Object.assign(new Error('missing'), {
        code: 'ORM.MUTATION_ROW_MISSING',
      });
    }
    return toReminderRecord(row);
  }
}

function toReminderRecord(row: UserReminder): ReminderEntryRecord {
  return {
    id: row.id,
    userId: row.userId,
    currentMedicineId: row.currentMedicineId,
    label: row.label,
    scheduledHour: row.scheduledHour,
    scheduledMinute: row.scheduledMinute,
    daysOfWeek: row.daysOfWeek,
    startDate: dateOnlyFromDbOrNull(row.startDate),
    endDate: dateOnlyFromDbOrNull(row.endDate),
    isActive: row.isActive,
    note: row.note,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDeliveryRecord(row: UserReminderDelivery): ReminderDeliveryRecord {
  return {
    id: row.id,
    reminderId: row.reminderId,
    deviceId: row.deviceId,
    channel: row.channel,
    status: row.status,
    scheduledFor: row.scheduledFor,
    deliveredAt: row.deliveredAt,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
  };
}

function toReminderWrite(data: ReminderCreate) {
  return {
    userId: data.userId,
    currentMedicineId: data.currentMedicineId,
    label: data.label,
    scheduledHour: data.scheduledHour,
    scheduledMinute: data.scheduledMinute,
    daysOfWeek: jsonOrNull(data.daysOfWeek),
    startDate: dateOnlyToDbOrNull(data.startDate),
    endDate: dateOnlyToDbOrNull(data.endDate),
    isActive: data.isActive,
    note: data.note,
  };
}

function toGroupSharedWrite(shared: ReminderGroupUpsert['shared']) {
  return {
    currentMedicineId: shared.currentMedicineId,
    label: shared.label,
    daysOfWeek: jsonOrNull(shared.daysOfWeek),
    startDate: dateOnlyToDbOrNull(shared.startDate),
    endDate: dateOnlyToDbOrNull(shared.endDate),
    isActive: shared.isActive,
    note: shared.note,
  };
}

function toReminderPatch(data: ReminderUpdate) {
  return {
    ...(data.currentMedicineId !== undefined
      ? { currentMedicineId: data.currentMedicineId }
      : {}),
    ...(data.label !== undefined ? { label: data.label } : {}),
    ...(data.scheduledHour !== undefined
      ? { scheduledHour: data.scheduledHour }
      : {}),
    ...(data.scheduledMinute !== undefined
      ? { scheduledMinute: data.scheduledMinute }
      : {}),
    ...(data.daysOfWeek !== undefined
      ? { daysOfWeek: jsonOrNull(data.daysOfWeek) }
      : {}),
    ...(data.startDate !== undefined
      ? { startDate: dateOnlyToDbOrNull(data.startDate) }
      : {}),
    ...(data.endDate !== undefined
      ? { endDate: dateOnlyToDbOrNull(data.endDate) }
      : {}),
    ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    ...(data.note !== undefined ? { note: data.note } : {}),
    ...(data.deletedAt !== undefined ? { deletedAt: data.deletedAt } : {}),
  };
}

function jsonOrNull(value: JsonValue): JsonValue | null {
  return value == null ? null : toJsonValue(value);
}
