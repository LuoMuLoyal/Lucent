import { buildMedicationSlotStats } from './slot-stats.js';

const reminder = (
  overrides: Partial<
    Parameters<typeof buildMedicationSlotStats>[0]['reminders'][number]
  > = {},
) => ({
  id: 'reminder-1',
  currentMedicineId: 'med-1',
  scheduledHour: 8,
  scheduledMinute: 0,
  daysOfWeek: null,
  startDate: null,
  endDate: null,
  ...overrides,
});

const dose = (
  overrides: Partial<
    Parameters<typeof buildMedicationSlotStats>[0]['doseLogs'][number]
  > = {},
) => ({
  currentMedicineId: 'med-1',
  reminderId: 'reminder-1',
  status: 'taken' as const,
  scheduledFor: new Date('2026-07-09T00:00:00.000Z'),
  scheduledTime: '08:00',
  ...overrides,
});

describe('buildMedicationSlotStats', () => {
  it('counts only due slots and treats future pending slots as uncovered', () => {
    const stats = buildMedicationSlotStats({
      date: '2026-07-09',
      reminders: [
        reminder({ id: 'reminder-8', scheduledHour: 8, scheduledMinute: 0 }),
        reminder({ id: 'reminder-20', scheduledHour: 20, scheduledMinute: 0 }),
      ],
      doseLogs: [dose({ reminderId: 'reminder-8', scheduledTime: '08:00' })],
      timezone: 'Asia/Shanghai',
      now: new Date('2026-07-09T02:00:00.000Z'),
    });

    expect(stats).toMatchObject({
      value: 100,
      state: 'observed',
      coverage: 'sufficient',
      sources: ['reminder_plan'],
      observedCount: 1,
      expectedCount: 1,
      takenCount: 1,
      skippedCount: 0,
      unconfirmedCount: 1,
      overdueUnconfirmedCount: 0,
    });
  });

  it('returns a real zero when every due slot is unconfirmed', () => {
    const stats = buildMedicationSlotStats({
      date: '2026-07-09',
      reminders: [reminder()],
      doseLogs: [],
      timezone: 'Asia/Shanghai',
      now: new Date('2026-07-09T03:00:00.000Z'),
    });

    expect(stats).toMatchObject({
      value: 0,
      state: 'observed',
      coverage: 'partial',
      observedCount: 0,
      expectedCount: 1,
      overdueUnconfirmedCount: 1,
    });
  });

  it('keeps unconfirmed due slots inside the grace window out of overdue but in the denominator', () => {
    const stats = buildMedicationSlotStats({
      date: '2026-07-09',
      reminders: [reminder()],
      doseLogs: [],
      timezone: 'Asia/Shanghai',
      now: new Date('2026-07-09T00:15:00.000Z'),
    });

    expect(stats).toMatchObject({
      value: 0,
      state: 'observed',
      coverage: 'partial',
      expectedCount: 1,
      unconfirmedCount: 1,
      overdueUnconfirmedCount: 0,
    });
  });

  it('ignores unplanned temporary logs and returns unknown with no due slots', () => {
    const stats = buildMedicationSlotStats({
      date: '2026-07-09',
      reminders: [reminder({ scheduledHour: 20 })],
      doseLogs: [
        dose({ reminderId: null, scheduledTime: null }),
        dose({ reminderId: null, scheduledTime: null, status: 'skipped' }),
      ],
      timezone: 'Asia/Shanghai',
      now: new Date('2026-07-09T02:00:00.000Z'),
    });

    expect(stats).toMatchObject({
      value: null,
      state: 'unknown',
      coverage: 'none',
      sources: [],
      observedCount: 0,
      expectedCount: null,
      takenCount: 0,
      skippedCount: 0,
    });
  });

  it('counts all slots as due for past dates and uses the user timezone', () => {
    const stats = buildMedicationSlotStats({
      date: '2026-07-08',
      reminders: [reminder({ scheduledHour: 23 })],
      doseLogs: [],
      timezone: 'UTC',
      now: new Date('2026-07-09T02:00:00.000Z'),
    });

    expect(stats.expectedCount).toBe(1);
    expect(stats.overdueUnconfirmedCount).toBe(1);
  });
});
