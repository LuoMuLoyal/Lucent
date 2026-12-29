import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { EventOutcome, EventStatus, Prisma } from '#generated/prisma/client.js';
import { fromPrismaResult, parseDateOnly } from '../../../../common/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  EventRepositoryPort,
  type EventCheckInRecord,
  type EventCoverageRecord,
  type EventCreateInput,
  type EventPageQuery,
  type EventRecord,
  type EventUpdateInput,
} from '../../application/ports/events.js';

const eventSelect = {
  id: true,
  userId: true,
  title: true,
  kind: true,
  status: true,
  startedAt: true,
  endedAt: true,
  outcome: true,
  reasonRecordId: true,
  deletedAt: true,
  medicines: { select: { currentMedicineId: true } },
} satisfies Prisma.EventSelect;

const checkInSelect = {
  id: true,
  eventId: true,
  date: true,
  outcome: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EventCheckInSelect;

type EventRow = Prisma.EventGetPayload<{
  select: typeof eventSelect;
}>;

type LockedEventRow = {
  id: string;
  status: EventStatus;
};

@Injectable()
export class PrismaEvents extends EventRepositoryPort {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  override async findActiveByUserId(userId: string) {
    const row = await this.prisma.event.findFirst({
      where: {
        userId,
        status: EventStatus.active,
        deletedAt: null,
      },
      select: eventSelect,
    });
    return row == null ? null : this.toEventRecord(row);
  }

  override async findById(eventId: string) {
    const row = await this.prisma.event.findFirst({
      where: {
        id: eventId,
        deletedAt: null,
      },
      select: eventSelect,
    });
    return row == null ? null : this.toEventRecord(row);
  }

  override async findManyByUserId(userId: string) {
    const rows = await this.prisma.event.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      select: eventSelect,
    });
    return rows.map((row) => this.toEventRecord(row));
  }

  override async findPageByUserId(userId: string, query: EventPageQuery) {
    const statusWhere: Prisma.EventWhereInput = {
      userId,
      deletedAt: null,
    };
    if (query.status != null) {
      statusWhere.status = query.status;
    }
    const pageWhere: Prisma.EventWhereInput =
      query.cursor == null
        ? statusWhere
        : {
            ...statusWhere,
            OR: [
              { startedAt: { lt: query.cursor.startedAt } },
              {
                startedAt: query.cursor.startedAt,
                id: { lt: query.cursor.id },
              },
            ],
          };

    // Two independent queries: the page rows (one extra row probes whether
    // another page exists) and the status-filtered total. The cursor bound
    // deliberately does not apply to the count, so `total` is an approximate
    // snapshot — it counts the whole filter, not the remaining pages.
    const [rows, total] = await Promise.all([
      this.prisma.event.findMany({
        where: pageWhere,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        // One extra row probes whether another page exists.
        take: query.limit + 1,
        select: eventSelect,
      }),
      this.prisma.event.count({ where: statusWhere }),
    ]);
    const hasMore = rows.length > query.limit;
    return {
      items: rows.slice(0, query.limit).map((row) => this.toEventRecord(row)),
      hasMore,
      total,
    };
  }

  override async findMostRecentEndedByUserId(userId: string) {
    const row = await this.prisma.event.findFirst({
      where: {
        userId,
        status: EventStatus.ended,
        deletedAt: null,
      },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      select: eventSelect,
    });
    return row == null ? null : this.toEventRecord(row);
  }

  override async findCheckIn(userId: string, eventId: string, date: string) {
    const row = await this.prisma.eventCheckIn.findFirst({
      where: {
        eventId,
        date: parseDateOnly(date),
        event: { userId, deletedAt: null },
      },
      select: checkInSelect,
    });
    return row == null ? null : this.toCheckInRecord(row);
  }

  override async findCheckIns(userId: string, eventId: string) {
    const rows = await this.prisma.eventCheckIn.findMany({
      where: {
        eventId,
        event: { userId, deletedAt: null },
      },
      select: checkInSelect,
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => this.toCheckInRecord(row));
  }

  override async findCheckInCoverage(
    userId: string,
    eventId: string,
  ): Promise<EventCoverageRecord> {
    const rows = await this.prisma.eventCheckIn.findMany({
      where: {
        eventId,
        event: { userId, deletedAt: null },
      },
      select: { date: true },
      orderBy: { date: 'asc' },
    });
    return {
      checkInCount: rows.length,
      firstCheckInDate: rows[0]?.date ?? null,
      lastCheckInDate: rows.at(-1)?.date ?? null,
    };
  }

  override async findOwnedCurrentMedicineIds(
    userId: string,
    medicineIds: string[],
  ): Promise<string[]> {
    if (medicineIds.length === 0) {
      return [];
    }

    const rows = await this.prisma.userCurrentMedicine.findMany({
      where: { userId, id: { in: medicineIds }, isCurrent: true },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  override async findOwnedReasonRecord(
    userId: string,
    recordId: string,
  ): Promise<boolean> {
    const row = await this.prisma.userRecord.findFirst({
      where: { id: recordId, userId, deletedAt: null },
      select: { id: true },
    });
    return row != null;
  }

  override create(
    input: EventCreateInput,
  ): ResultAsync<EventRecord, DomainFailure> {
    // P2002 (active-event or clientEventId unique constraint race) maps to
    // RESOURCE_CONFLICT via fromPrismaResult; unknown errors are re-thrown.
    return fromPrismaResult(this.createRow(input));
  }

  private async createRow(input: EventCreateInput): Promise<EventRecord> {
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.event.create({
        data: {
          userId: input.userId,
          title: input.title,
          kind: input.kind,
          status: input.status,
          startedAt: input.startedAt,
          reasonRecordId: input.reasonRecordId,
        },
        select: { id: true },
      });

      if (input.currentMedicineIds.length > 0) {
        await tx.eventMedicine.createMany({
          data: input.currentMedicineIds.map((currentMedicineId) => ({
            eventId: created.id,
            currentMedicineId,
          })),
        });
      }

      return tx.event.findFirst({
        where: { id: created.id, userId: input.userId, deletedAt: null },
        select: eventSelect,
      });
    });

    if (row == null) {
      throw new InternalServerErrorException(
        'Created health event could not be read back.',
      );
    }
    return this.toEventRecord(row);
  }

  override update(
    userId: string,
    eventId: string,
    input: EventUpdateInput,
  ): ResultAsync<EventRecord | null, DomainFailure> {
    return fromPrismaResult(this.updateRow(userId, eventId, input));
  }

  private async updateRow(
    userId: string,
    eventId: string,
    input: EventUpdateInput,
  ): Promise<EventRecord | null> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const event = await this.lockEvent(tx, userId, eventId);
      if (event?.status !== EventStatus.active) {
        return null;
      }

      const result = await tx.event.updateMany({
        where: {
          id: eventId,
          userId,
          status: EventStatus.active,
          deletedAt: null,
        },
        data: {
          status: input.status,
          endedAt: input.endedAt,
          outcome: input.outcome,
        },
      });

      if (result.count === 0) {
        return null;
      }

      return true;
    });

    if (!updated) {
      return null;
    }

    const row = await this.prisma.event.findFirst({
      where: { id: eventId, userId, deletedAt: null },
      select: eventSelect,
    });
    return row == null ? null : this.toEventRecord(row);
  }

  override upsertCheckIn(
    userId: string,
    eventId: string,
    date: string,
    outcome: EventOutcome,
  ): ResultAsync<EventCheckInRecord | null, DomainFailure> {
    return fromPrismaResult(
      this.upsertCheckInRow(userId, eventId, date, outcome),
    );
  }

  private async upsertCheckInRow(
    userId: string,
    eventId: string,
    date: string,
    outcome: EventOutcome,
  ): Promise<EventCheckInRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      const event = await this.lockEvent(tx, userId, eventId);
      if (event?.status !== EventStatus.active) {
        return null;
      }

      return tx.eventCheckIn.upsert({
        where: {
          eventId_date: { eventId, date: parseDateOnly(date) },
        },
        create: { eventId, date: parseDateOnly(date), outcome },
        update: { outcome },
        select: checkInSelect,
      });
    });
  }

  private async lockEvent(
    tx: Prisma.TransactionClient,
    userId: string,
    eventId: string,
  ): Promise<LockedEventRow | null> {
    const rows = await tx.$queryRaw<LockedEventRow[]>(Prisma.sql`
      SELECT id, status
      FROM events
      WHERE id = ${eventId}
        AND user_id = ${userId}
        AND deleted_at IS NULL
      FOR UPDATE
    `);
    return rows[0] ?? null;
  }

  override async findUserTimezone(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { profile: { select: { timezone: true } } },
    });
    return user?.profile?.timezone ?? null;
  }

  private toEventRecord(row: EventRow): EventRecord {
    return {
      id: row.id,
      userId: row.userId,
      title: row.title,
      kind: row.kind,
      status: row.status,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      outcome: row.outcome,
      reasonRecordId: row.reasonRecordId,
      deletedAt: row.deletedAt,
      currentMedicineIds: row.medicines.map(
        (medicine) => medicine.currentMedicineId,
      ),
    };
  }

  private toCheckInRecord(
    row: Prisma.EventCheckInGetPayload<{
      select: typeof checkInSelect;
    }>,
  ): EventCheckInRecord {
    return row;
  }
}
