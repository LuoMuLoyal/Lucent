import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { DomainEventPublisher, now } from '../../../../common/index.js';
import { DomainFailureException } from '../../../../common/result/index.js';
import {
  createDomainFailure,
  err,
  errAsync,
  fromPromise,
  ok,
  okAsync,
  type DomainFailure,
  type Result,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { ReminderRepositoryPort } from '../../application/ports/reminder-repository.js';
import type { CreateMedicineReminderDto } from '../../application/ports/create-reminder.js';

import type { UpdateMedicineReminderDto } from '../../application/ports/update-reminder.js';
import type { UpsertMedicineReminderGroupDto } from '../../application/ports/upsert-group.js';
import type { ReminderEntryItemDto } from '../../application/ports/reminder-resource.js';
import type { ReminderDeliveryItemDto } from '../../application/ports/delivery-resource.js';
import { RemindersOwnership } from '../../application/use_cases/ownership.js';
import { RemindersMapper } from '../../application/read_models/mapper.js';
import {
  REMINDER_CHANGED,
  type ReminderChangedPayload,
} from '../../../../common/events/domain-events.js';

@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(
    private readonly repository: ReminderRepositoryPort,
    private readonly ownershipService: RemindersOwnership,
    private readonly mapperService: RemindersMapper,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async list(userId: string, activeOnly = false) {
    const items = await this.repository.listReminders(userId, activeOnly);

    return { items: items.map((item) => this.mapperService.toItem(item)) };
  }

  create(
    userId: string,
    dto: CreateMedicineReminderDto,
  ): ResultAsync<ReminderEntryItemDto, DomainFailure> {
    return this.ownershipService
      .ensureCurrentMedicineOwnedByUser(userId, dto.currentMedicineId ?? null)
      .andThen(() =>
        this.mapperResult(() => this.mapperService.toCreateData(userId, dto)),
      )
      .andThen((data) => this.repository.createReminder(data))
      .andThen((record) =>
        this.afterWrite(userId, () => this.mapperService.toItem(record)),
      );
  }

  update(
    userId: string,
    id: string,
    dto: UpdateMedicineReminderDto,
  ): ResultAsync<ReminderEntryItemDto, DomainFailure> {
    return this.ownershipService
      .ensureOwnedByUser(userId, id)
      .andThen((existing) => {
        const medicineCheck =
          dto.currentMedicineId !== undefined
            ? this.ownershipService.ensureCurrentMedicineOwnedByUser(
                userId,
                dto.currentMedicineId,
              )
            : okAsync(undefined);

        return medicineCheck
          .andThen(() =>
            this.mapperResult(() =>
              this.mapperService.toUpdateData(dto, existing),
            ),
          )
          .andThen((data) => this.repository.updateReminder(id, data))
          .andThen((record) =>
            this.afterWrite(userId, () => this.mapperService.toItem(record)),
          );
      });
  }

  delete(userId: string, id: string): ResultAsync<void, DomainFailure> {
    return this.ownershipService
      .ensureOwnedByUser(userId, id)
      .andThen(() =>
        this.repository.updateReminder(id, {
          deletedAt: now(),
          isActive: false,
        }),
      )
      .andThen(() =>
        fromPromise(this.emitReminderChanged(userId), (error) => {
          throw error;
        }).map(() => undefined),
      );
  }

  upsertGroup(
    userId: string,
    dto: UpsertMedicineReminderGroupDto,
  ): ResultAsync<{ items: ReminderEntryItemDto[] }, DomainFailure> {
    if (dto.slots.length === 0) {
      return errAsync(this.validationFailed());
    }

    const slotIds = dto.slots
      .map((slot) => slot.id)
      .filter((id): id is string => id != null);
    if (new Set(slotIds).size !== slotIds.length) {
      return errAsync(this.validationFailed());
    }

    return this.ownershipService
      .ensureCurrentMedicineOwnedByUser(userId, dto.currentMedicineId)
      .andThen(() =>
        this.mapperResult(() =>
          this.mapperService.toGroupUpsertData(userId, dto),
        ),
      )
      .andThen((creates) =>
        this.mapperResult(() => this.mapperService.toGroupUpdateData(dto)).map(
          (shared) => ({ creates, shared }),
        ),
      )
      .andThen(({ creates, shared }) => {
        const incomingIds = Array.from(new Set(slotIds));
        // Inside the transaction on purpose (ADR-0025 E0): the outbox row
        // joins this transaction, so a rollback drops the event too instead
        // of leaving a "reminder changed" fact for a write that never
        // committed. Delivery remains asynchronous and at-least-once.
        return fromPromise(
          this.repository.upsertGroup(
            {
              userId,
              currentMedicineId: dto.currentMedicineId,
              incomingIds,
              shared,
              creates,
              slots: dto.slots.map((slot) => ({
                id: slot.id ?? null,
                scheduledHour: slot.scheduledHour,
                scheduledMinute: slot.scheduledMinute,
              })),
              deletedAt: now(),
            },
            () =>
              this.publisher.publish(REMINDER_CHANGED, {
                userId,
              } satisfies ReminderChangedPayload),
          ),
          (error) => {
            if (error instanceof DomainFailureException) {
              return error.failure;
            }
            throw error;
          },
        ).map((rows) => ({
          items: rows.map((row) => this.mapperService.toItem(row)),
        }));
      });
  }

  private async emitReminderChanged(userId: string): Promise<void> {
    try {
      await this.publisher.publish(REMINDER_CHANGED, {
        userId,
      } satisfies ReminderChangedPayload);
    } catch (error) {
      this.logger.error(
        'Failed to emit reminder.changed event',
        error instanceof Error ? error.stack : undefined,
        {
          userId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  listDeliveries(
    userId: string,
    date?: string,
    limit = 20,
  ): ResultAsync<{ items: ReminderDeliveryItemDto[] }, DomainFailure> {
    const filter = this.mapperResult(() =>
      this.mapperService.toDeliveryFilter(userId, date),
    );
    if (filter.isErr()) {
      return errAsync(filter.error);
    }

    return fromPromise(
      this.repository.listDeliveries(
        filter.value,
        this.mapperService.capDeliveryLimit(limit),
      ),
      (error) => {
        throw error;
      },
    ).map((items) => ({
      items: items.map((item) => this.mapperService.toDeliveryItem(item)),
    }));
  }

  /**
   * Runs a synchronous mapper build that may reject invalid input. The legacy
   * mapper throws `BadRequestException` for expected validation failures;
   * those are folded into `VALIDATION_FAILED`. Anything else rethrows.
   */
  private mapperResult<T>(build: () => T): Result<T, DomainFailure> {
    try {
      return ok(build());
    } catch (error) {
      if (error instanceof BadRequestException) {
        return err(this.validationFailed());
      }
      throw error;
    }
  }

  /** Best-effort domain event emission, then maps the written record. */
  private afterWrite<T>(
    userId: string,
    build: () => T,
  ): ResultAsync<T, DomainFailure> {
    return fromPromise(this.emitReminderChanged(userId), (error) => {
      throw error;
    }).map(build);
  }

  private validationFailed(): DomainFailure {
    return createDomainFailure({
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    });
  }
}
