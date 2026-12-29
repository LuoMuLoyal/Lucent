import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { dateOnlyFromDb, PrismaService } from '../../../../prisma/index.js';
import type {
  Event,
  EventCheckIn,
  EventMedicine,
} from '../../../../common/contracts/prisma.js';
import {
  EventOutcome,
  EventStatus,
} from '../../../../common/contracts/prisma.js';
import { fromPrismaResult } from '../../../../common/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import type { LucentTransaction } from '../../../../common/events/transaction-scope.js';
import {
  EventRepositoryPort,
  type EventCheckInRecord,
  type EventCoverageRecord,
  type EventCreateInput,
  type EventPageQuery,
  type EventRecord,
  type EventUpdateInput,
} from '../../application/ports/events.js';

const EVENT_SELECT = [
  'id',
  'userId',
  'title',
  'kind',
  'status',
  'startedAt',
  'endedAt',
  'outcome',
  'reasonRecordId',
  'deletedAt',
] as const;

const CHECK_IN_SELECT = [
  'id',
  'eventId',
  'date',
  'outcome',
  'createdAt',
  'updatedAt',
] as const;

type EventRow = Pick<Event, (typeof EVENT_SELECT)[number]> & {
  medicines: Array<Pick<EventMedicine, 'currentMedicineId'>>;
};

type CheckInRow = Pick<EventCheckIn, (typeof CHECK_IN_SELECT)[number]>;

type EventOrm = PrismaService['orm'];

@Injectable()
export class PrismaEvents extends EventRepositoryPort {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  override async findActiveByUserId(userId: string) {
    const row = await this.eventQuery(this.prisma.orm)
      .where({
        userId,
        status: EventStatus.active,
        deletedAt: null,
      })
      .first();
    return row == null ? null : this.toEventRecord(row);
  }

  override async findById(eventId: string) {
    const row = await this.eventQuery(this.prisma.orm)
      .where({
        id: eventId,
        deletedAt: null,
      })
      .first();
    return row == null ? null : this.toEventRecord(row);
  }

  override async findManyByUserId(userId: string) {
    const rows = await this.eventQuery(this.prisma.orm)
      .where({ userId, deletedAt: null })
      .orderBy([(row) => row.startedAt.desc(), (row) => row.id.desc()])
      .all();
    return rows.map((row) => this.toEventRecord(row));
  }

  override async findPageByUserId(userId: string, query: EventPageQuery) {
    const status = query.status;
    const cursor = query.cursor;
    const events = this.eventQuery(this.prisma.orm)
      .where({ userId, deletedAt: null })
      .with((q) => status != null && q.where({ status }));
    const page = events
      .orderBy([(row) => row.startedAt.desc(), (row) => row.id.desc()])
      .with(
        (q) =>
          cursor != null &&
          q.cursor({ startedAt: cursor.startedAt, id: cursor.id }),
      )
      .limit(query.limit + 1);

    // Two independent queries: the page rows (one extra row probes whether
    // another page exists) and the status-filtered total. The cursor bound
    // deliberately does not apply to the count, so `total` is an approximate
    // snapshot — it counts the whole filter, not the remaining pages.
    const [rows, counted] = await Promise.all([
      page.all(),
      events.aggregate((agg) => ({ n: agg.count() })),
    ]);
    const hasMore = rows.length > query.limit;
    return {
      items: rows.slice(0, query.limit).map((row) => this.toEventRecord(row)),
      hasMore,
      total: counted.n,
    };
  }

  override async findMostRecentEndedByUserId(userId: string) {
    const row = await this.eventQuery(this.prisma.orm)
      .where({
        userId,
        status: EventStatus.ended,
        deletedAt: null,
      })
      .orderBy([(event) => event.startedAt.desc(), (event) => event.id.desc()])
      .first();
    return row == null ? null : this.toEventRecord(row);
  }

  override async findCheckIn(userId: string, eventId: string, date: string) {
    const row = await this.prisma.orm.EventCheckIn.where({ eventId, date })
      .where((checkIn) => checkIn.event.some({ userId, deletedAt: null }))
      .select(...CHECK_IN_SELECT)
      .first();
    return row == null ? null : this.toCheckInRecord(row);
  }

  override async findCheckIns(userId: string, eventId: string) {
    const rows = await this.prisma.orm.EventCheckIn.where({ eventId })
      .where((checkIn) => checkIn.event.some({ userId, deletedAt: null }))
      .select(...CHECK_IN_SELECT)
      .orderBy((checkIn) => checkIn.date.asc())
      .all();
    return rows.map((row) => this.toCheckInRecord(row));
  }

  override async findCheckInCoverage(
    userId: string,
    eventId: string,
  ): Promise<EventCoverageRecord> {
    const rows = await this.prisma.orm.EventCheckIn.where({ eventId })
      .where((checkIn) => checkIn.event.some({ userId, deletedAt: null }))
      .select('date')
      .orderBy((checkIn) => checkIn.date.asc())
      .all();
    const first = rows[0];
    const last = rows.at(-1);
    return {
      checkInCount: rows.length,
      firstCheckInDate: first == null ? null : dateOnlyFromDb(first.date),
      lastCheckInDate: last == null ? null : dateOnlyFromDb(last.date),
    };
  }

  override async findOwnedCurrentMedicineIds(
    userId: string,
    medicineIds: string[],
  ): Promise<string[]> {
    if (medicineIds.length === 0) {
      return [];
    }

    const rows = await this.prisma.orm.UserCurrentMedicine.where({
      userId,
      isCurrent: true,
    })
      .where((medicine) => medicine.id.in(medicineIds))
      .select('id')
      .all();
    return rows.map((row) => row.id);
  }

  override async findOwnedReasonRecord(
    userId: string,
    recordId: string,
  ): Promise<boolean> {
    const row = await this.prisma.orm.UserRecord.where({
      id: recordId,
      userId,
      deletedAt: null,
    })
      .select('id')
      .first();
    return row != null;
  }

  override create(
    input: EventCreateInput,
  ): ResultAsync<EventRecord, DomainFailure> {
    // Unique constraint races (active-event or clientEventId) map to
    // RESOURCE_CONFLICT via fromPrismaResult; unknown errors are re-thrown.
    return fromPrismaResult(this.createRow(input));
  }

  private async createRow(input: EventCreateInput): Promise<EventRecord> {
    const row = await this.prisma.db.transaction(async (tx) => {
      const created = await tx.orm.public.Event.select('id').create({
        userId: input.userId,
        title: input.title,
        kind: input.kind,
        status: input.status,
        startedAt: input.startedAt,
        reasonRecordId: input.reasonRecordId,
      });

      if (input.currentMedicineIds.length > 0) {
        await tx.orm.public.EventMedicine.createAll(
          input.currentMedicineIds.map((currentMedicineId) => ({
            eventId: created.id,
            currentMedicineId,
          })),
        );
      }

      return this.eventQuery(tx.orm.public)
        .where({ id: created.id, userId: input.userId, deletedAt: null })
        .first();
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
    const updated = await this.prisma.db.transaction(async (tx) => {
      const event = await this.lockEvent(tx, userId, eventId);
      if (event?.status !== EventStatus.active) {
        return null;
      }

      const count = await tx.orm.public.Event.where({
        id: eventId,
        userId,
        status: EventStatus.active,
        deletedAt: null,
      }).updateAndCount({
        status: input.status,
        endedAt: input.endedAt,
        outcome: input.outcome,
      });

      if (count === 0) {
        return null;
      }

      return true;
    });

    if (!updated) {
      return null;
    }

    const row = await this.eventQuery(this.prisma.orm)
      .where({ id: eventId, userId, deletedAt: null })
      .first();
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
    return this.prisma.db.transaction(async (tx) => {
      const event = await this.lockEvent(tx, userId, eventId);
      if (event?.status !== EventStatus.active) {
        return null;
      }

      const row = await tx.orm.public.EventCheckIn.select(
        ...CHECK_IN_SELECT,
      ).upsert({
        conflictOn: ['eventId', 'date'],
        create: { eventId, date, outcome },
        update: { outcome },
      });
      return this.toCheckInRecord(row);
    });
  }

  private async lockEvent(
    tx: LucentTransaction,
    userId: string,
    eventId: string,
  ): Promise<{ id: string; status: EventStatus } | null> {
    // `forNoKeyUpdate` blocks writers of this event without taking
    // `FOR UPDATE`, which would conflict with the `FOR KEY SHARE` that
    // check-in and medicine inserts take on the parent row.
    return tx.orm.public.Event.where({
      id: eventId,
      userId,
      deletedAt: null,
    })
      .select('id', 'status')
      .forNoKeyUpdate()
      .first();
  }

  override async findUserTimezone(userId: string): Promise<string | null> {
    const user = await this.prisma.orm.User.where({
      id: userId,
      deletedAt: null,
    })
      .select('id')
      .include('profile', (profile) => profile.select('timezone'))
      .first();
    return user?.profile?.timezone ?? null;
  }

  private eventQuery(orm: EventOrm) {
    return orm.Event.select(...EVENT_SELECT).include('medicines', (medicines) =>
      medicines.select('currentMedicineId'),
    );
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

  private toCheckInRecord(row: CheckInRow): EventCheckInRecord {
    return {
      id: row.id,
      eventId: row.eventId,
      date: dateOnlyFromDb(row.date),
      outcome: row.outcome,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
