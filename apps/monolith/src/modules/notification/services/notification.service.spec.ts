import { NotificationService } from './notification.service.js';

async function unwrapOk<T>(
  result: ReturnType<NotificationService['patch']>,
): Promise<T> {
  const outcome = await result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
  if (!outcome.ok) {
    throw new Error(`Expected ok result, got ${outcome.error.code}`);
  }
  return outcome.value as T;
}

function preferenceRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    userId: 'user-1',
    isHealthAlertsEnabled: true,
    isWeeklyInsightEnabled: false,
    isWaterRemindersEnabled: true,
    isSleepReminderEnabled: false,
    sleepBedtimeMinutes: null,
    sleepWakeTimeMinutes: null,
    isProactiveAssistantEnabled: false,
    isDndEnabled: false,
    dndStartMinutes: null,
    dndEndMinutes: null,
    createdAt: new Date('2026-08-20T00:00:00.000Z'),
    updatedAt: new Date('2026-08-20T00:00:00.000Z'),
    ...overrides,
  };
}

function buildSettingsCollection() {
  const collection = {
    where: vi.fn(),
    first: vi.fn(),
    upsert: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.upsert.mockResolvedValue(preferenceRow());
  return collection;
}

describe('NotificationService', () => {
  it('returns default values and configured=false when the row is missing', async () => {
    const settings = buildSettingsCollection();
    const service = new NotificationService({
      orm: { UserNotificationSettings: settings },
    } as never);

    await expect(service.get('user-1')).resolves.toEqual({
      isHealthAlertsEnabled: true,
      isWeeklyInsightEnabled: false,
      isWaterRemindersEnabled: true,
      isSleepReminderEnabled: false,
      sleepBedtimeMinutes: null,
      sleepWakeTimeMinutes: null,
      isProactiveAssistantEnabled: false,
      isDndEnabled: false,
      dndStartMinutes: null,
      dndEndMinutes: null,
      configured: false,
      updatedAt: null,
    });
  });

  it('patches only supplied fields and returns the configured row', async () => {
    const updatedAt = new Date('2026-08-20T01:02:03.000Z');
    const settings = buildSettingsCollection();
    settings.upsert.mockResolvedValue(
      preferenceRow({
        isHealthAlertsEnabled: false,
        isWeeklyInsightEnabled: true,
        sleepBedtimeMinutes: 1380,
        updatedAt,
      }),
    );
    const service = new NotificationService({
      orm: { UserNotificationSettings: settings },
    } as never);

    await expect(
      unwrapOk(
        service.patch('user-1', {
          isHealthAlertsEnabled: false,
          isWeeklyInsightEnabled: true,
          sleepBedtimeMinutes: 1380,
        }),
      ),
    ).resolves.toEqual({
      isHealthAlertsEnabled: false,
      isWeeklyInsightEnabled: true,
      isWaterRemindersEnabled: true,
      isSleepReminderEnabled: false,
      sleepBedtimeMinutes: 1380,
      sleepWakeTimeMinutes: null,
      isProactiveAssistantEnabled: false,
      isDndEnabled: false,
      dndStartMinutes: null,
      dndEndMinutes: null,
      configured: true,
      updatedAt: updatedAt.toISOString(),
    });

    expect(settings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        conflictOn: ['userId'],
        update: {
          isHealthAlertsEnabled: false,
          isWeeklyInsightEnabled: true,
          sleepBedtimeMinutes: 1380,
        },
      }),
    );
  });

  it.each([-1, 1440])(
    'rejects sleep time minute %s outside 0..1439 with VALIDATION_FAILED',
    async (minutes) => {
      const settings = buildSettingsCollection();
      const service = new NotificationService({
        orm: { UserNotificationSettings: settings },
      } as never);

      const outcome = await service
        .patch('user-1', { sleepBedtimeMinutes: minutes })
        .match(
          (value) => ({ ok: true as const, value }),
          (error) => ({ ok: false as const, error }),
        );

      expect(outcome).toMatchObject({
        ok: false,
        error: { kind: 'validation', code: 'VALIDATION_FAILED' },
      });
      expect(settings.upsert).not.toHaveBeenCalled();
    },
  );

  it('returns the current row without writing when the payload is empty', async () => {
    const settings = buildSettingsCollection();
    const service = new NotificationService({
      orm: { UserNotificationSettings: settings },
    } as never);

    await expect(unwrapOk(service.patch('user-1', {}))).resolves.toMatchObject({
      configured: false,
    });
    expect(settings.upsert).not.toHaveBeenCalled();
  });

  it.each(['sleep_shortfall', 'event_check_in_trend', 'deteriorating_symptom'])(
    'maps %s to isHealthAlertsEnabled',
    async (ruleId) => {
      const settings = buildSettingsCollection();
      settings.first.mockResolvedValue(
        preferenceRow({ isHealthAlertsEnabled: false }),
      );
      const service = new NotificationService({
        orm: { UserNotificationSettings: settings },
      } as never);

      await expect(service.isRuleEnabled('user-1', ruleId)).resolves.toBe(
        false,
      );
    },
  );

  it('maps water_behind_target only to isWaterRemindersEnabled', async () => {
    const settings = buildSettingsCollection();
    settings.first.mockResolvedValue(
      preferenceRow({ isHealthAlertsEnabled: false }),
    );
    const service = new NotificationService({
      orm: { UserNotificationSettings: settings },
    } as never);

    await expect(
      service.isRuleEnabled('user-1', 'water_behind_target'),
    ).resolves.toBe(true);
  });

  it('does not gate missed_dose_pending with notification preferences', async () => {
    const settings = buildSettingsCollection();
    const service = new NotificationService({
      orm: { UserNotificationSettings: settings },
    } as never);

    await expect(
      service.isRuleEnabled('user-1', 'missed_dose_pending'),
    ).resolves.toBe(true);
    expect(settings.where).not.toHaveBeenCalled();
  });

  it('fails closed when a gated-rule preference read fails', async () => {
    const settings = buildSettingsCollection();
    settings.first.mockRejectedValue(new Error('database unavailable'));
    const service = new NotificationService({
      orm: { UserNotificationSettings: settings },
    } as never);

    await expect(
      service.isRuleEnabled('user-1', 'sleep_shortfall'),
    ).resolves.toBe(false);
    await expect(
      service.isRuleEnabled('user-1', 'water_behind_target'),
    ).resolves.toBe(false);
  });
});
