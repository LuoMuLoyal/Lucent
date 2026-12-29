import { normalizeNullableText } from '../../../../common/index.js';
import { formatDateOnly } from '../../../../common/index.js';
import { parseDateOnly } from '../../../../common/index.js';
import { BadRequestException, Injectable } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';

import type { CreateMedicineReminderDto } from '../../application/ports/create-reminder.js';

import type { UpdateMedicineReminderDto } from '../../application/ports/update-reminder.js';
import type { UpsertMedicineReminderGroupDto } from '../../application/ports/upsert-group.js';
import type {
  ReminderCreate,
  ReminderDeliveryFilter,
  ReminderEntryRecord,
  OwnedMedicineReminderRecord,
  ReminderDeliveryRecord,
  ReminderGroupShared,
  ReminderUpdate,
} from '../../application/ports/reminder-records.js';
import type { JsonValue } from '../../../../common/contracts/prisma.js';

@Injectable()
export class RemindersMapper {
  constructor(private readonly i18n: I18nService) {}
  toCreateData(userId: string, dto: CreateMedicineReminderDto): ReminderCreate {
    const startDate = this.parseOptionalDate(dto.startDate);
    const endDate = this.parseOptionalDate(dto.endDate);
    this.assertValidDateWindow(startDate, endDate);

    return {
      userId,
      currentMedicineId: dto.currentMedicineId ?? null,
      label: normalizeNullableText(dto.label),
      scheduledHour: dto.scheduledHour,
      scheduledMinute: dto.scheduledMinute,
      daysOfWeek: this.normalizeDaysOfWeek(dto.daysOfWeek),
      startDate,
      endDate,
      isActive: dto.isActive ?? true,
      note: normalizeNullableText(dto.note),
    };
  }

  toUpdateData(
    dto: UpdateMedicineReminderDto,
    existing: OwnedMedicineReminderRecord,
  ): ReminderUpdate {
    const data: ReminderUpdate = {};

    if (dto.currentMedicineId !== undefined) {
      data.currentMedicineId = dto.currentMedicineId;
    }
    if (dto.label !== undefined) {
      data.label = normalizeNullableText(dto.label);
    }
    if (dto.scheduledHour !== undefined) {
      data.scheduledHour = dto.scheduledHour;
    }
    if (dto.scheduledMinute !== undefined) {
      data.scheduledMinute = dto.scheduledMinute;
    }
    if (dto.daysOfWeek !== undefined) {
      data.daysOfWeek = this.normalizeDaysOfWeek(dto.daysOfWeek);
    }

    const startDate =
      dto.startDate === undefined
        ? existing.startDate
        : this.parseOptionalDate(dto.startDate);
    const endDate =
      dto.endDate === undefined
        ? existing.endDate
        : this.parseOptionalDate(dto.endDate);
    this.assertValidDateWindow(startDate, endDate);

    if (dto.startDate !== undefined) {
      data.startDate = startDate;
    }
    if (dto.endDate !== undefined) {
      data.endDate = endDate;
    }
    if (dto.isActive !== undefined) {
      data.isActive = dto.isActive;
    }
    if (dto.note !== undefined) {
      data.note = normalizeNullableText(dto.note);
    }

    return data;
  }

  toGroupUpsertData(
    userId: string,
    dto: UpsertMedicineReminderGroupDto,
  ): ReminderCreate[] {
    const shared = this.toGroupSharedData(dto);

    return dto.slots.map((slot) => ({
      userId,
      ...shared,
      scheduledHour: slot.scheduledHour,
      scheduledMinute: slot.scheduledMinute,
    }));
  }

  toGroupUpdateData(dto: UpsertMedicineReminderGroupDto): ReminderGroupShared {
    return this.toGroupSharedData(dto);
  }

  toDeliveryFilter(userId: string, date?: string): ReminderDeliveryFilter {
    const filter: ReminderDeliveryFilter = { userId };

    if (date != null && date.trim().length > 0) {
      const start = this.parseRequiredDate(date);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 1);
      filter.scheduledFrom = start;
      filter.scheduledTo = end;
    }

    return filter;
  }

  capDeliveryLimit(limit: number): number {
    return Math.min(Math.max(limit, 1), 100);
  }

  toItem(record: ReminderEntryRecord) {
    return {
      id: record.id,
      currentMedicineId: record.currentMedicineId,
      label: record.label,
      scheduledHour: record.scheduledHour,
      scheduledMinute: record.scheduledMinute,
      daysOfWeek: this.parseDaysOfWeek(record.daysOfWeek),
      startDate: formatDateOnly(record.startDate),
      endDate: formatDateOnly(record.endDate),
      isActive: record.isActive,
      note: record.note,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  toDeliveryItem(record: ReminderDeliveryRecord) {
    return {
      id: record.id,
      reminderId: record.reminderId,
      deviceId: record.deviceId,
      channel: record.channel,
      status: record.status,
      scheduledFor: record.scheduledFor.toISOString(),
      deliveredAt: record.deliveredAt?.toISOString() ?? null,
      errorMessage: record.errorMessage,
      createdAt: record.createdAt.toISOString(),
    };
  }

  private toGroupSharedData(
    dto: UpsertMedicineReminderGroupDto,
  ): ReminderGroupShared {
    const startDate = this.parseOptionalDate(dto.startDate);
    const endDate = this.parseOptionalDate(dto.endDate);
    this.assertValidDateWindow(startDate, endDate);

    return {
      currentMedicineId: dto.currentMedicineId,
      label: normalizeNullableText(dto.label),
      daysOfWeek: this.normalizeDaysOfWeek(dto.daysOfWeek),
      startDate,
      endDate,
      isActive: dto.isActive ?? true,
      note: normalizeNullableText(dto.note),
    };
  }

  private normalizeDaysOfWeek(value: number[] | null | undefined): JsonValue {
    if (value == null) {
      return null;
    }

    const unique = Array.from(new Set(value)).sort((a, b) => a - b);
    if (unique.length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: this.i18n.t('reminder.days_of_week_empty'),
      });
    }

    return unique;
  }

  private parseDaysOfWeek(value: unknown) {
    if (!Array.isArray(value)) {
      return null;
    }

    return value.filter((day): day is number => typeof day === 'number');
  }

  private parseOptionalDate(value: string | null | undefined) {
    if (value == null) {
      return null;
    }

    return this.parseRequiredDate(value);
  }

  private parseRequiredDate(value: string) {
    const parsed = parseDateOnly(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: this.i18n.t('reminder.invalid_date'),
      });
    }

    return parsed;
  }

  private assertValidDateWindow(startDate: Date | null, endDate: Date | null) {
    if (startDate != null && endDate != null && endDate < startDate) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: this.i18n.t('reminder.end_before_start'),
      });
    }
  }
}
