import { Injectable } from '@nestjs/common';
import {
  EventKind,
  EventOutcome,
  EventStatus,
  ProductEventLogName,
  ProductEventLogResult,
  ProductEventLogSurface,
} from '../../../../common/contracts/prisma.js';
import {
  DEFAULT_USER_TIMEZONE,
  DomainEventPublisher,
  formatDateOnlyInTimezone,
  now,
} from '../../../../common/index.js';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  EventRepositoryPort,
  type EventView,
  type EventRecord,
} from '../ports/events.js';
import {
  EVENT_CHANGED,
  type EventChangedPayload,
} from '../../../../common/events/domain-events.js';
import { ProductEventLogService } from '../../../product/index.js';

/**
 * `ProductEventLogResult` mirrors `EventOutcome` string-for-string in the
 * schema (improved/unchanged/worsened); the explicit switch keeps the link
 * visible and type-checked.
 */
export function toProductEventResult(
  outcome: EventOutcome,
): ProductEventLogResult {
  switch (outcome) {
    case EventOutcome.improved:
      return ProductEventLogResult.improved;
    case EventOutcome.unchanged:
      return ProductEventLogResult.unchanged;
    case EventOutcome.worsened:
      return ProductEventLogResult.worsened;
  }
}

export interface CreateEventInput {
  title: string;
  kind?: EventKind | undefined;
  startedAt?: Date | undefined;
  reasonRecordId?: string | null | undefined;
  currentMedicineIds?: string[] | undefined;
}

export interface EndEventInput {
  outcome?: string;
}

export interface EventListView {
  items: EventView[];
  total: number;
}

export function parseEventOutcome(value: unknown): EventOutcome | undefined {
  if (
    value === EventOutcome.improved ||
    value === EventOutcome.unchanged ||
    value === EventOutcome.worsened
  ) {
    return value;
  }
  return undefined;
}

@Injectable()
export class EventsService {
  constructor(
    private readonly repository: EventRepositoryPort,
    private readonly publisher: DomainEventPublisher,
    private readonly productEventLog: ProductEventLogService,
  ) {}

  create(
    userId: string,
    input: CreateEventInput,
  ): ResultAsync<EventRecord, DomainFailure> {
    return fromPromise(this.repository.findActiveByUserId(userId), (error) => {
      throw error;
    }).andThen((active) => {
      if (active != null) {
        return errAsync(
          createDomainFailure({
            kind: 'conflict',
            code: 'RECORD_ALREADY_EXISTS',
          }),
        );
      }

      const currentMedicineIds = [...new Set(input.currentMedicineIds ?? [])];
      return fromPromise(
        this.repository.findOwnedCurrentMedicineIds(userId, currentMedicineIds),
        (error) => {
          throw error;
        },
      ).andThen((ownedMedicineIds) => {
        if (new Set(ownedMedicineIds).size !== currentMedicineIds.length) {
          return errAsync(this.notFound());
        }

        const reasonRecordId = input.reasonRecordId ?? null;
        if (reasonRecordId == null) {
          return this.persistCreate(
            userId,
            input,
            currentMedicineIds,
            reasonRecordId,
          );
        }
        return fromPromise(
          this.repository.findOwnedReasonRecord(userId, reasonRecordId),
          (error) => {
            throw error;
          },
        ).andThen((owned) => {
          if (!owned) {
            return errAsync(this.notFound());
          }
          return this.persistCreate(
            userId,
            input,
            currentMedicineIds,
            reasonRecordId,
          );
        });
      });
    });
  }

  private persistCreate(
    userId: string,
    input: CreateEventInput,
    currentMedicineIds: string[],
    reasonRecordId: string | null,
  ): ResultAsync<EventRecord, DomainFailure> {
    return this.repository
      .create({
        userId,
        title: input.title,
        kind: input.kind ?? EventKind.symptom,
        status: EventStatus.active,
        startedAt: input.startedAt ?? now(),
        reasonRecordId,
        currentMedicineIds,
      })
      .andThen((created) => {
        return (
          fromPromise(this.repository.findUserTimezone(userId), (error) => {
            throw error;
          })
            .andThen((timezone) =>
              fromPromise(
                this.publisher.publish(EVENT_CHANGED, {
                  userId,
                  eventId: created.id,
                  date: formatDateOnlyInTimezone(
                    created.startedAt,
                    timezone ?? DEFAULT_USER_TIMEZONE,
                  ),
                  change: 'create',
                  kind: created.kind ?? EventKind.symptom,
                } satisfies EventChangedPayload),
                (error) => {
                  throw error;
                },
              ),
            )
            // Server-authoritative lifecycle event — emitted only after the
            // create write succeeded; the client must not re-report
            // health_event_started. Deterministic clientEventId: a client retry
            // that re-runs this idempotent create is deduped by the
            // (userId, clientEventId) unique constraint. Caveat: a user-supplied
            // `startedAt` more than 24h in the future fails the product-event
            // future-skew check, so the started event is dropped
            // (low-sensitivity log + emission-failure metric only — the main
            // create is unaffected).
            .andThen(() =>
              fromPromise(
                this.productEventLog.emitServerEvent(userId, {
                  name: ProductEventLogName.health_event_started,
                  surface: ProductEventLogSurface.review,
                  result: ProductEventLogResult.success,
                  eventStatus: EventStatus.active,
                  occurredAt: created.startedAt,
                  clientEventId: `server-health-started-${created.id}`,
                }),
                (error) => {
                  throw error;
                },
              ),
            )
            .map(() => created)
        );
      });
  }

  findById(
    userId: string,
    eventId: string,
  ): ResultAsync<EventRecord, DomainFailure> {
    return this.ensureOwnedByUser(userId, eventId);
  }

  findActive(userId: string): Promise<EventRecord | null> {
    return this.repository.findActiveByUserId(userId);
  }

  async findActiveView(
    userId: string,
    date?: string,
  ): Promise<EventView | null> {
    const event = await this.findActive(userId);
    return event == null ? null : this.buildView(userId, event, date);
  }

  async listViews(userId: string, date?: string): Promise<EventListView> {
    const events = await this.repository.findManyByUserId(userId);
    if (events.length === 0) {
      return { items: [], total: 0 };
    }

    const resolvedDate = await this.resolveViewDate(userId, date);
    const items = await Promise.all(
      events.map((event) => this.buildView(userId, event, resolvedDate)),
    );
    return { items, total: items.length };
  }

  findByIdView(
    userId: string,
    eventId: string,
    date?: string,
  ): ResultAsync<EventView, DomainFailure> {
    return this.findById(userId, eventId).andThen((event) =>
      this.buildViewAsResult(userId, event, date),
    );
  }

  ensureOwnedByUser(
    userId: string,
    eventId: string,
  ): ResultAsync<EventRecord, DomainFailure> {
    return fromPromise(this.repository.findById(eventId), (error) => {
      throw error;
    }).andThen((event) => {
      if (event == null) {
        return errAsync(this.notFound());
      }
      if (event.userId !== userId) {
        return errAsync(
          createDomainFailure({ kind: 'authorization', code: 'FORBIDDEN' }),
        );
      }
      return okAsync(event);
    });
  }

  ensureActiveOwnedByUser(
    userId: string,
    eventId: string,
  ): ResultAsync<EventRecord, DomainFailure> {
    return this.ensureOwnedByUser(userId, eventId).andThen((event) => {
      if (event.status !== EventStatus.active) {
        return errAsync(this.validationFailed());
      }
      return okAsync(event);
    });
  }

  end(
    userId: string,
    eventId: string,
    input: EndEventInput | string | undefined,
  ): ResultAsync<EventRecord, DomainFailure> {
    const outcome = parseEventOutcome(
      typeof input === 'string' ? input : input?.outcome,
    );
    if (outcome == null) {
      return errAsync(this.validationFailed());
    }
    return this.ensureOwnedByUser(userId, eventId).andThen((event) => {
      if (event.status !== EventStatus.active) {
        return errAsync(this.validationFailed());
      }

      const endedAt = now();
      return fromPromise(this.repository.findUserTimezone(userId), (error) => {
        throw error;
      }).andThen((timezone) =>
        this.repository
          .update(userId, eventId, {
            status: EventStatus.ended,
            endedAt,
            outcome,
          })
          .andThen((updated) => {
            if (updated == null) {
              return errAsync(this.notFound());
            }
            return (
              fromPromise(
                this.publisher.publish(EVENT_CHANGED, {
                  userId,
                  eventId,
                  date: formatDateOnlyInTimezone(
                    endedAt,
                    timezone ?? DEFAULT_USER_TIMEZONE,
                  ),
                  change: 'end',
                  kind: updated.kind ?? EventKind.symptom,
                } satisfies EventChangedPayload),
                (error) => {
                  throw error;
                },
              )
                // The end flow carries the definitive outcome, so
                // health_event_ended reports it as `result`;
                // health_event_outcome_confirmed belongs to the daily check-in
                // (CheckInsService) — no double emission. Deterministic
                // clientEventId dedupes retries that re-run this idempotent
                // end write.
                .andThen(() =>
                  fromPromise(
                    this.productEventLog.emitServerEvent(userId, {
                      name: ProductEventLogName.health_event_ended,
                      surface: ProductEventLogSurface.review,
                      result: toProductEventResult(outcome),
                      eventStatus: EventStatus.ended,
                      occurredAt: endedAt,
                      clientEventId: `server-health-ended-${eventId}`,
                    }),
                    (error) => {
                      throw error;
                    },
                  ),
                )
                .map(() => updated)
            );
          }),
      );
    });
  }

  private buildViewAsResult(
    userId: string,
    event: EventRecord,
    date?: string,
  ): ResultAsync<EventView, DomainFailure> {
    return fromPromise(this.buildView(userId, event, date), (error) => {
      throw error;
    });
  }

  private async buildView(
    userId: string,
    event: EventRecord,
    date?: string,
  ): Promise<EventView> {
    const resolvedDate = await this.resolveViewDate(userId, date);
    const [checkIn, coverage] = await Promise.all([
      this.repository.findCheckIn(userId, event.id, resolvedDate),
      this.repository.findCheckInCoverage(userId, event.id),
    ]);
    return { ...event, checkIn, coverage };
  }

  private async resolveViewDate(
    userId: string,
    date?: string,
  ): Promise<string> {
    if (date != null) {
      return date;
    }

    const timezone = await this.repository.findUserTimezone(userId);
    return formatDateOnlyInTimezone(now(), timezone ?? DEFAULT_USER_TIMEZONE);
  }

  private notFound(): DomainFailure {
    return createDomainFailure({
      kind: 'not_found',
      code: 'RESOURCE_NOT_FOUND',
    });
  }

  private validationFailed(): DomainFailure {
    return createDomainFailure({
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    });
  }
}
