/**
 * Outbox publisher for cross-context domain events (ADR-0024, refined by ADR-0025).
 *
 * Producers append events to `domain_events` inside the same transaction as
 * the aggregate write; this service polls the outbox, re-dispatches events to
 * the in-process event bus, and marks delivery. Rows are append-only in
 * semantics — delivery failure only bumps `attempts` / stores `lastError`, the
 * row itself is never mutated into a different event.
 *
 * Two timestamps, two meanings:
 *
 * - `dispatchedAt` — fan-out finished (every subscriber has its job). A row
 *   past this point is never re-emitted by the poller.
 * - `publishedAt` — settled. `publishedAt IS NULL` stays the claim predicate,
 *   so a crash between `dispatchedAt` and `publishedAt` re-claims the row and
 *   settles it without delivering a second time.
 *
 * ## Two phases, because fan-out is not a database operation
 *
 * Phase 1 (transaction): claim one row with `FOR UPDATE SKIP LOCKED` and stamp
 * `dispatchedAt`. Phase 2 (**outside** the transaction): hand the row to the
 * fan-out service, which enqueues BullMQ jobs — Redis I/O. Keeping the enqueue
 * inside the transaction would hold a pooled Postgres connection and the row
 * lock for the whole Redis round-trip, which is precisely what
 * `prisma-transaction.runner.ts` forbids ("Outbox joins, side effects do not").
 *
 * The gap this opens is already covered: if the process dies after enqueue but
 * before `publishedAt`, the next poll re-claims the row, sees `dispatchedAt`
 * set, and settles it **without** re-delivering. When `dispatchedAt` and
 * `publishedAt` are stamped together at claim time (single-row happy path) that
 * window does not exist at all.
 *
 * A row is claimed, emitted, and settled one at a time, and the poll cycle is
 * non-reentrant (see `cycleInFlight`): overlapping cycles would each open their
 * own connection and starve the pool — on 2026-11-28 that produced 247
 * "Outbox poll cycle failed" plus 294 "Unable to start a transaction".
 */

import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { DomainEventFanOutService } from './domain-events-fanout.service.js';
import { activeTransaction } from './transaction-scope.js';
import {
  OUTBOX_MAX_ATTEMPTS,
  OUTBOX_POLL_INTERVAL_MS,
} from './outbox-tunings.js';
import { PrismaService } from '../../prisma/index.js';

/** How many unpublished rows a single publish cycle handles. */
export const OUTBOX_BATCH_SIZE = 50;

type OutboxRow = {
  id: string;
  event_name: string;
  payload_version: number;
  payload: Prisma.JsonValue;
  occurred_at: Date;
  attempts: number;
  dispatched_at: Date | null;
};

/** Prisma's unique-constraint violation code. */
const PRISMA_UNIQUE_VIOLATION = 'P2002';

export interface DomainEventAppendInput {
  /** Owning bounded context, e.g. `auth` or `medicines`. */
  context: string;
  aggregateType: string;
  aggregateId: string;
  /** Published event name, past tense, e.g. `account_registered`. */
  eventName: string;
  /** Already checked minimal payload (never raw domain content). */
  payload: Record<string, unknown>;
  payloadVersion?: number;
  /**
   * Idempotency key for one aggregate change, e.g.
   * `daily-record.changed:user-1:2026-10-24:abc`. Appending an existing key is
   * a no-op that returns the existing row id, so a retried request or a
   * duplicate flush cannot fan out twice. The key is scoped by
   * `<event-name>:` so two contexts can reuse the same aggregate-local id
   * without colliding on the unique index.
   */
  dedupeKey?: string;
  metadata?: Record<string, unknown>;
}

export interface OutboxPublishOutcome {
  delivered: number;
  failed: number;
  parked: number;
}

@Injectable()
export class DomainEventOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DomainEventOutboxService.name);
  private timer: NodeJS.Timeout | null = null;
  /**
   * Guards against overlapping poll cycles.
   *
   * `setInterval` fires on a fixed clock regardless of whether the previous
   * run finished. One cycle can touch up to `OUTBOX_BATCH_SIZE` rows, each
   * opening a transaction; if it runs longer than the interval the cycles pile
   * up, every one competing for a pool connection until Prisma reports
   * "Unable to start a transaction in the given time". Skipping instead of
   * queueing keeps peak concurrency at one cycle per process.
   */
  private cycleInFlight = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly fanOutService: DomainEventFanOutService,
  ) {}

  /**
   * Persists a domain event.
   *
   * **Joins the caller's local transaction automatically.** When the caller is
   * inside `PrismaTransactionRunner.transaction()`, the active
   * `Prisma.TransactionClient` is picked up from the ambient scope
   * (`transaction-scope.ts`), so the outbox row commits or rolls back with the
   * aggregate write. Callers outside a transaction keep the standalone
   * behaviour. An explicit `tx` still wins when passed.
   *
   * This buys *local* atomicity only: delivery to consumers stays
   * at-least-once and asynchronous, so the system as a whole remains
   * eventually consistent (ADR-0025).
   *
   * With a `dedupeKey`, an existing row wins and its id is returned: the
   * unique index makes the check atomic across instances (a concurrent insert
   * loses the race with P2002 and falls back to the winner's row).
   */
  async append(
    input: DomainEventAppendInput,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const client = tx ?? activeTransaction() ?? this.prisma;
    const create = async (): Promise<string> => {
      const row = await client.domainEvent.create({
        data: {
          context: input.context,
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          eventName: input.eventName,
          payloadVersion: input.payloadVersion ?? 1,
          payload: asJson(input.payload),
          metadata: input.metadata ? asJson(input.metadata) : Prisma.DbNull,
          ...(input.dedupeKey != null ? { dedupeKey: input.dedupeKey } : {}),
        },
        select: { id: true },
      });
      return row.id;
    };

    const dedupeKey = input.dedupeKey;
    if (dedupeKey == null) {
      return create();
    }
    const existing = await client.domainEvent.findUnique({
      where: { dedupeKey },
      select: { id: true },
    });
    if (existing != null) {
      return existing.id;
    }
    try {
      return await create();
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      const winner = await client.domainEvent.findUnique({
        where: { dedupeKey },
        select: { id: true },
      });
      if (winner != null) {
        return winner.id;
      }
      throw error;
    }
  }

  /**
   * Drains unpublished rows in `occurred_at` order. Never throws — failures
   * are recorded on the rows and retried next poll.
   */
  async publishPending(): Promise<OutboxPublishOutcome> {
    const outcome: OutboxPublishOutcome = {
      delivered: 0,
      failed: 0,
      parked: 0,
    };
    for (let i = 0; i < OUTBOX_BATCH_SIZE; i += 1) {
      const row = await this.dispatchOne();
      if (row === null) {
        break;
      }
      if (row.success) {
        outcome.delivered += 1;
      } else if (row.parked) {
        outcome.parked += 1;
      } else {
        outcome.failed += 1;
      }
    }
    return outcome;
  }

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.safePublishPending();
    }, OUTBOX_POLL_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async safePublishPending(): Promise<void> {
    if (this.cycleInFlight) {
      // The previous cycle is still running; running a second one in parallel
      // is what exhausted the pool. The next tick will pick up where it left.
      return;
    }
    this.cycleInFlight = true;
    try {
      await this.publishPending();
    } catch (error) {
      this.logger.warn(
        `Outbox poll cycle failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      this.cycleInFlight = false;
    }
  }

  /**
   * Claims, fans out, and settles exactly one row.
   *
   * **Two phases.** The transaction only claims the row
   * (`FOR UPDATE SKIP LOCKED`) and stamps `dispatchedAt`; the fan-out — which
   * enqueues BullMQ jobs over Redis — runs after the transaction commits. See
   * the file header for why the enqueue must not sit inside the transaction,
   * and why the resulting crash window is safe.
   *
   * Returns `null` when nothing is claimable.
   */
  private async dispatchOne(): Promise<{
    success: boolean;
    parked: boolean;
  } | null> {
    const claimed = await this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<OutboxRow[]>(Prisma.sql`
        SELECT id, event_name, payload, payload_version, occurred_at, attempts, dispatched_at
        FROM "domain_events"
        WHERE published_at IS NULL AND attempts < ${OUTBOX_MAX_ATTEMPTS}
        ORDER BY occurred_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `);
      if (!row) {
        return null;
      }
      // Stamp `dispatchedAt` in the same transaction that claims the row. A
      // leased row is invisible to other pollers, so this is safe; and if the
      // fan-out below never happens, the next claim settles the row instead of
      // delivering it twice (at-most-once for a row that reached this point).
      if (row.dispatched_at == null) {
        await tx.domainEvent.update({
          where: { id: row.id },
          data: { dispatchedAt: new Date() },
        });
      }
      return row;
    });

    if (claimed === null) {
      return null;
    }

    const parkedBefore = claimed.attempts + 1 >= OUTBOX_MAX_ATTEMPTS;

    // Phase 2: side effects, deliberately outside the transaction.
    if (claimed.dispatched_at == null) {
      try {
        await this.fanOut(claimed);
      } catch (error) {
        this.logger.warn(
          `Outbox delivery failed: ${claimed.event_name} (${claimed.id}), attempt ${String(
            claimed.attempts + 1,
          )}/${String(OUTBOX_MAX_ATTEMPTS)}: ${outboxErrorMessage(error)}`,
        );
        await this.recordFailure(claimed, error);
        return { success: false, parked: parkedBefore };
      }
    }

    await this.prisma.domainEvent.update({
      where: { id: claimed.id },
      data: { publishedAt: new Date() },
    });
    return { success: true, parked: false };
  }

  /**
   * Hands the row to the fan-out service. A failed delivery throws so the
   * caller records `attempts` / `lastError` and retries on the next poll.
   */
  private async fanOut(row: OutboxRow): Promise<void> {
    const outcome = await this.fanOutService.fanOut({
      id: row.id,
      eventName: row.event_name,
      payloadVersion: row.payload_version,
      occurredAt: row.occurred_at,
      payload: asPayloadObject(row.payload),
    });
    if (outcome.kind === 'failed') {
      throw outcome.error;
    }
  }

  private async recordFailure(row: OutboxRow, error: unknown): Promise<void> {
    await this.prisma.domainEvent.update({
      where: { id: row.id },
      data: {
        attempts: { increment: 1 },
        lastError: outboxErrorMessage(error).slice(0, 2000),
      },
    });
  }
}

function outboxErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string' && error.length > 0) {
    return error;
  }
  return 'unknown error';
}

/** Ensures the column value is JSON-safe (prisma Json accepts plain objects). */
function asJson(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/** Reads the stored JSON payload back as a plain object (never null/array). */
function asPayloadObject(value: Prisma.JsonValue): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
}

/** True when `error` is Prisma's unique-constraint violation (P2002). */
function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === PRISMA_UNIQUE_VIOLATION
  );
}
