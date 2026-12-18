import { describe, expect, it, vi } from 'vitest';

import {
  errAsync,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import type { DoseLogExportReaderPort } from '../../../dose/index.js';
import type { HealthEventsOwnershipService } from '../../../health-events/index.js';
import type { DailyRecordExportReaderPort } from '../../../record/index.js';
import type { RemindersService } from '../../../reminder/index.js';
import type { IUserSettingsPort } from '../../../settings/index.js';
import type { UserService } from '../../../user/index.js';
import type { IUserContextReader } from '../../../context/index.js';
import { PortabilityService } from './portability.service.js';

const now = new Date('2026-12-18T10:00:00.000Z');

async function unwrapOk<T>(result: ResultAsync<T, DomainFailure>): Promise<T> {
  const outcome = await result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
  if (!outcome.ok) {
    throw new Error(`Expected ok result, got ${outcome.error.code}`);
  }
  return outcome.value;
}

async function collectResult<T>(
  result: ResultAsync<T, DomainFailure>,
): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

function buildService(overrides?: {
  user?: unknown;
  context?: ReturnType<IUserContextReader['getForUser']>;
}) {
  const users = {
    findById: vi.fn().mockResolvedValue(
      overrides?.user === undefined
        ? {
            id: 'u1',
            email: 'u1@example.test',
            nickname: 'Lumi',
            avatar: null,
            status: 'active',
            emailVerifiedAt: now,
            lastLoginAt: null,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-02T00:00:00.000Z'),
            deletedAt: null,
          }
        : overrides.user,
    ),
  } as unknown as UserService;
  const contextReader = {
    getForUser: vi.fn().mockReturnValue(
      overrides?.context ??
        okAsync({
          summary: {
            age: 30,
            onboardingCompleted: true,
            activeAllergyCount: 0,
            conditionCount: 0,
            currentMedicineCount: 0,
            missingCoreProfileFields: [],
          },
          profile: {
            birthDate: '1996-01-01',
            sexAtBirth: null,
            heightCm: null,
            weightKg: null,
            activityLevel: null,
            dietaryPreferences: null,
            locale: 'zh-CN',
            timezone: 'Asia/Shanghai',
            unitSystem: null,
            onboardingCompletedAt: null,
            extras: null,
          },
          allergies: [],
          conditions: [],
          currentMedicines: [],
          archivedMedicines: [],
        }),
    ),
  } as unknown as IUserContextReader;
  const records = {
    listAllForExport: vi.fn().mockResolvedValue([
      {
        id: 'rec-1',
        kind: 'note',
        healthEventId: null,
        occurredAt: '2026-12-01',
        occurredTime: null,
        title: 'Note',
        value: null,
        unit: null,
        note: 'hello',
        source: 'manual',
        payload: null,
        mealAnalysisStatus: null,
        mealAnalysisUpdatedAt: null,
        mealAnalysisFailureReason: null,
        mealHeadline: null,
        mealCalorieMin: null,
        mealCalorieMax: null,
        mealCalorieBucket: null,
        attachments: [],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]),
  } as unknown as DailyRecordExportReaderPort;
  const doseLogs = {
    listAllForExport: vi.fn().mockResolvedValue([
      {
        id: 'dose-1',
        userId: 'u1',
        healthEventId: null,
        currentMedicineId: 'med-1',
        reminderId: 'rem-1',
        status: 'taken',
        scheduledFor: new Date('2026-12-01T00:00:00.000Z'),
        scheduledTime: '08:00',
        doseText: '1 tablet',
        note: null,
        source: 'manual',
        takenAt: now,
        deletedAt: null,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    ]),
  } as unknown as DoseLogExportReaderPort;
  const reminders = {
    list: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'rem-1',
          currentMedicineId: 'med-1',
          label: null,
          scheduledHour: 8,
          scheduledMinute: 0,
          daysOfWeek: null,
          startDate: null,
          endDate: null,
          isActive: true,
          note: null,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    }),
  } as unknown as RemindersService;
  const healthEvents = {
    findManyByUser: vi.fn().mockResolvedValue([
      {
        id: 'ev-1',
        userId: 'u1',
        title: 'Headache',
        kind: 'symptom',
        status: 'ended',
        startedAt: new Date('2026-12-01T00:00:00.000Z'),
        endedAt: new Date('2026-12-03T00:00:00.000Z'),
        outcome: 'improved',
        reasonRecordId: null,
        deletedAt: null,
        currentMedicineIds: ['med-1'],
      },
    ]),
    findCheckIns: vi.fn().mockResolvedValue([
      {
        id: 'ci-1',
        eventId: 'ev-1',
        date: new Date('2026-12-02T00:00:00.000Z'),
        outcome: 'improved',
        createdAt: new Date('2026-12-02T08:00:00.000Z'),
        updatedAt: new Date('2026-12-02T08:00:00.000Z'),
      },
    ]),
  } as unknown as HealthEventsOwnershipService;
  const settings = {
    getSettings: vi.fn().mockResolvedValue({
      digestEnabled: true,
      dataSharingConsent: false,
      assistantEnabled: true,
      assistantMemoryEnabled: false,
      assistantAgentMode: 'default',
      waterTargetCount: 8,
      assistantContext: {
        healthProfile: true,
        records: true,
        sleepRecords: false,
        currentMedicines: true,
      },
      updatedAt: null,
      passwordReauthenticationRequired: false,
    }),
  } as unknown as IUserSettingsPort;

  return new PortabilityService(
    users,
    contextReader,
    records,
    doseLogs,
    reminders,
    healthEvents,
    settings,
  );
}

describe('PortabilityService', () => {
  it('assembles every section through the owning readers', async () => {
    const service = buildService();
    const result = await unwrapOk(service.export('u1'));

    expect(result.schemaVersion).toBe(1);
    expect(result.account.email).toBe('u1@example.test');
    expect(result.account.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(result.dailyRecords.map((r) => r.id)).toEqual(['rec-1']);
    expect(result.reminders.map((r) => r.id)).toEqual(['rem-1']);
    expect(result.doseLogs).toEqual([
      expect.objectContaining({
        id: 'dose-1',
        scheduledFor: '2026-12-01',
        scheduledTime: '08:00',
        takenAt: '2026-12-18T10:00:00.000Z',
      }),
    ]);
    expect(result.healthEvents).toEqual([
      expect.objectContaining({
        id: 'ev-1',
        title: 'Headache',
        kind: 'symptom',
        startedAt: '2026-12-01T00:00:00.000Z',
        endedAt: '2026-12-03T00:00:00.000Z',
        currentMedicineIds: ['med-1'],
        checkIns: [
          expect.objectContaining({
            id: 'ci-1',
            date: '2026-12-02',
            outcome: 'improved',
          }),
        ],
      }),
    ]);
    expect(result.settings.waterTargetCount).toBe(8);
  });

  it('returns RESOURCE_NOT_FOUND when the account no longer exists', async () => {
    const service = buildService({ user: null });
    const result = await collectResult(service.export('missing'));
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
    });
  });

  it('propagates a context read failure', async () => {
    const failure = {
      _tag: 'DomainFailure' as const,
      kind: 'not_found' as const,
      code: 'RESOURCE_NOT_FOUND' as const,
    };
    const service = buildService({
      context: errAsync(failure as DomainFailure),
    });
    const result = await collectResult(service.export('u1'));
    expect(result).toMatchObject({ ok: false, error: failure });
  });
});
