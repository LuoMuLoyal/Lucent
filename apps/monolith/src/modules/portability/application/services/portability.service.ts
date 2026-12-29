import { Injectable } from '@nestjs/common';

import { formatDateOnly, now } from '../../../../common/index.js';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { IUserContextReader } from '../../../context/index.js';
import type { ContextResponseData } from '../../../context/index.js';
import { DoseLogExportReaderPort } from '../../../dose/index.js';
import { EventsOwnershipService } from '../../../events/index.js';
import type { EventRecord } from '../../../events/index.js';
import { DailyRecordExportReaderPort } from '../../../record/index.js';
import { RemindersService } from '../../../reminder/index.js';
import { IUserSettingsPort } from '../../../settings/index.js';
import { UserService } from '../../../user/index.js';
import type {
  PortableAccount,
  PortableDoseLog,
  PortableEvent,
  UserDataExport,
} from '../ports/user-data-export.js';

/**
 * Builds one complete, JSON-ready export of the user's raw health data.
 *
 * Each section is read through the owning context's published port/facade so
 * this module never reaches into another context's tables. The route returns
 * the payload directly: health datasets are small enough for a synchronous
 * export, and a direct response avoids object-storage credentials as a
 * prerequisite for exercising a GDPR/PIPL access request.
 */
@Injectable()
export class PortabilityService {
  constructor(
    private readonly users: UserService,
    private readonly contextReader: IUserContextReader,
    private readonly records: DailyRecordExportReaderPort,
    private readonly doseLogs: DoseLogExportReaderPort,
    private readonly reminders: RemindersService,
    private readonly events: EventsOwnershipService,
    private readonly settings: IUserSettingsPort,
  ) {}

  export(userId: string): ResultAsync<UserDataExport, DomainFailure> {
    return fromPromise(this.loadAccount(userId), (error) => {
      throw error;
    }).andThen((account) => {
      if (account == null) {
        return errAsync(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
          }),
        );
      }
      return this.contextReader.getForUser(userId).andThen((healthContext) =>
        fromPromise(this.collect(userId, account, healthContext), (error) => {
          throw error;
        }),
      );
    });
  }

  private async loadAccount(userId: string): Promise<PortableAccount | null> {
    const user = await this.users.findById(userId);
    if (user == null) return null;
    return {
      id: user.id,
      email: user.email,
      nickname: user.nickname,
      avatar: user.avatar,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  private async collect(
    userId: string,
    account: PortableAccount,
    healthContext: ContextResponseData,
  ): Promise<UserDataExport> {
    const [settings, reminderList, dailyRecords, doseLogs, eventRecords] =
      await Promise.all([
        this.settings.getSettings(userId),
        this.reminders.list(userId),
        this.records.listAllForExport(userId),
        this.doseLogs.listAllForExport(userId),
        this.events.findManyByUser(userId),
      ]);

    const events = await Promise.all(
      eventRecords.map((event) => this.mapEvent(userId, event)),
    );

    return {
      schemaVersion: 1,
      exportedAt: now().toISOString(),
      account,
      healthContext,
      dailyRecords,
      reminders: reminderList.items,
      doseLogs: doseLogs.map((record): PortableDoseLog => ({
        id: record.id,
        eventId: record.eventId,
        currentMedicineId: record.currentMedicineId,
        reminderId: record.reminderId,
        status: record.status,
        scheduledFor: formatDateOnly(record.scheduledFor),
        scheduledTime: record.scheduledTime,
        doseText: record.doseText,
        note: record.note,
        source: record.source,
        takenAt: record.takenAt?.toISOString() ?? null,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
      })),
      events,
      settings,
    };
  }

  private async mapEvent(
    userId: string,
    event: EventRecord,
  ): Promise<PortableEvent> {
    const checkIns = await this.events.findCheckIns(userId, event.id);
    return {
      id: event.id,
      title: event.title,
      kind: event.kind ?? 'symptom',
      status: event.status,
      startedAt: event.startedAt.toISOString(),
      endedAt: event.endedAt?.toISOString() ?? null,
      outcome: event.outcome,
      reasonRecordId: event.reasonRecordId,
      currentMedicineIds: event.currentMedicineIds,
      checkIns: checkIns.map((checkIn) => ({
        id: checkIn.id,
        date: formatDateOnly(checkIn.date),
        outcome: checkIn.outcome,
        createdAt: checkIn.createdAt.toISOString(),
        updatedAt: checkIn.updatedAt.toISOString(),
      })),
    };
  }
}
