import { ReminderSchedulerService } from '../../infrastructure/messaging/scheduler.js';
import { errAsync, okAsync } from '../../../../common/result/index.js';
import { createDomainFailure } from '../../../../common/result/index.js';
import type { NotificationsService } from '../../../notifications/index.js';
import type { PushDeliveryService } from '../../../notifications/index.js';
import type { ReminderDueIngress } from '../../../tickets/index.js';
import type { PrismaService } from '../../../../prisma/index.js';
import type { Cache } from 'cache-manager';
import type { I18nService } from 'nestjs-i18n';

// 2026-07-20T00:30:00.000Z = 08:30 Monday in Asia/Shanghai
const TEST_TIME = new Date('2026-07-20T00:30:00.000Z');

function buildReminderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'reminder-1',
    userId: 'user-1',
    label: 'Morning dose',
    scheduledHour: 8,
    scheduledMinute: 30,
    daysOfWeek: null,
    startDate: null,
    endDate: null,
    user: {
      profile: { timezone: null, locale: null },
    },
    ...overrides,
  };
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    orderBy: vi.fn(),
    with: vi.fn(),
    include: vi.fn(),
    limit: vi.fn(),
    select: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    createAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.with.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.all.mockResolvedValue([]);
  collection.first.mockResolvedValue(null);
  collection.createAndCount.mockResolvedValue(1);
  return collection;
}

function buildPrisma(overrides: Record<string, unknown> = {}) {
  return {
    orm: {
      UserReminder: buildCollection(),
      UserReminderDelivery: buildCollection(),
    },
    ...overrides,
  };
}

function buildNotifications() {
  return {
    createOrReplaceScoped: vi.fn().mockReturnValue(okAsync({} as never)),
  };
}

function buildPushDelivery() {
  return {
    // 未配置：errorCode 机器语义；errorMessage 人话（落审计行）
    sendToUser: vi.fn().mockResolvedValue({
      sent: false,
      errorCode: 'push_not_configured',
      errorMessage:
        'Push notifications are not configured on this deployment (PUSH_PROVIDER=none or credentials missing).',
    }),
  };
}

/** 简易内存缓存 fake：缺失视为未命中（undefined → 'unconfirmed'）。 */
function buildCache() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn((key: string) => Promise.resolve(store.get(key))),
    set: vi.fn((key: string, value: string, _ttl?: number) => {
      store.set(key, value);
      return Promise.resolve(value);
    }),
    del: vi.fn((key: string) => {
      store.delete(key);
      return Promise.resolve();
    }),
  };
}

/** i18n fake：仅实现调度器用到的两个 key，按 lang 返回中/英文案。 */
function buildI18n() {
  const t = vi.fn(
    (
      key: string,
      options?: { lang?: string; args?: Record<string, string> },
    ): string => {
      const lang = options?.lang ?? 'en';
      const args = options?.args ?? {};
      if (key === 'reminder.reminder_fallback_label') {
        return lang === 'en' ? 'Medication reminder' : '用药提醒';
      }
      if (key === 'reminder.reminder_due_content') {
        const label = args['label'] ?? '';
        return lang === 'en'
          ? `Time to take your medicine: ${label}`
          : `该吃药了：${label}`;
      }
      return key;
    },
  );
  return { t };
}

describe('ReminderSchedulerService', () => {
  let service: ReminderSchedulerService;
  let prisma: ReturnType<typeof buildPrisma>;
  let notifications: ReturnType<typeof buildNotifications>;
  let pushDelivery: ReturnType<typeof buildPushDelivery>;
  let cache: ReturnType<typeof buildCache>;
  let i18n: ReturnType<typeof buildI18n>;
  let dueIngress: { ingest: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TEST_TIME);

    prisma = buildPrisma();
    notifications = buildNotifications();
    pushDelivery = buildPushDelivery();
    cache = buildCache();
    i18n = buildI18n();
    dueIngress = { ingest: vi.fn().mockResolvedValue('stored') };

    service = new ReminderSchedulerService(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
      pushDelivery as unknown as PushDeliveryService,
      cache as unknown as Cache,
      i18n as unknown as I18nService,
      dueIngress as unknown as ReminderDueIngress,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** 收集写入的 push 审计行（channel='push' 的 createMany 调用）。 */
  function pushWrites(): Array<{ data: Record<string, unknown> }> {
    return prisma.orm.UserReminderDelivery.createAndCount.mock.calls
      .map((call) => call[0] as Array<Record<string, unknown>>)
      .filter((rows) => rows[0]?.['channel'] === 'push')
      .map((rows) => ({ data: rows[0] ?? {} }));
  }

  // ── No-op cases ──────────────────────────────────────────────────

  it('does nothing when no active reminders exist', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([]);

    await service.dispatchDueReminders();

    expect(prisma.orm.UserReminderDelivery.first).not.toHaveBeenCalled();
    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).not.toHaveBeenCalled();
    expect(notifications.createOrReplaceScoped).not.toHaveBeenCalled();
  });

  it('skips reminders whose scheduledHour does not match', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ scheduledHour: 9, scheduledMinute: 30 }),
    ]);

    await service.dispatchDueReminders();

    expect(prisma.orm.UserReminderDelivery.first).not.toHaveBeenCalled();
  });

  it('skips reminders whose scheduledMinute does not match', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ scheduledHour: 8, scheduledMinute: 31 }),
    ]);

    await service.dispatchDueReminders();

    expect(prisma.orm.UserReminderDelivery.first).not.toHaveBeenCalled();
  });

  it('skips reminders whose daysOfWeek does not include the current weekday', async () => {
    // 2026-07-20 is a Monday (weekday=1); set days to Sunday only
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ daysOfWeek: [0] }),
    ]);

    await service.dispatchDueReminders();

    expect(prisma.orm.UserReminderDelivery.first).not.toHaveBeenCalled();
  });

  it('skips reminders whose startDate is in the future', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ startDate: '2026-07-21' }),
    ]);

    await service.dispatchDueReminders();

    expect(prisma.orm.UserReminderDelivery.first).not.toHaveBeenCalled();
  });

  it('skips reminders whose endDate is in the past', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ endDate: '2026-07-19' }),
    ]);

    await service.dispatchDueReminders();

    expect(prisma.orm.UserReminderDelivery.first).not.toHaveBeenCalled();
  });

  // ── Happy path ───────────────────────────────────────────────────

  it('creates an in_app delivery record and sends a notification for a due reminder', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ label: 'Breakfast dose' }),
    ]);

    await service.dispatchDueReminders();

    // 站内去重检查按 in_app 通道过滤
    expect(prisma.orm.UserReminderDelivery.where).toHaveBeenCalledWith({
      reminderId: 'reminder-1',
      scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
      channel: 'in_app',
    });

    // in_app 审计行写入
    expect(prisma.orm.UserReminderDelivery.createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          userId: 'user-1',
          reminderId: 'reminder-1',
          channel: 'in_app',
          status: 'delivered',
          scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
      },
    );

    // 通知发送
    expect(notifications.createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        type: 'medicine_reminder',
        title: 'Breakfast dose',
        content: 'Time to take your medicine: Breakfast dose',
      }),
      expect.objectContaining({
        source: 'medicine_reminder_reminder-1',
      }),
    );

    // wake-dispatch ingress after successful in_app delivery
    expect(dueIngress.ingest).toHaveBeenCalledWith({
      userId: 'user-1',
      reminderId: 'reminder-1',
      scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
      localHour: 8,
      label: 'Breakfast dose',
    });
  });

  it('skips wake ingress when optional dependency is absent', async () => {
    service = new ReminderSchedulerService(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
      pushDelivery as unknown as PushDeliveryService,
      cache as unknown as Cache,
      i18n as unknown as I18nService,
    );
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ label: 'Solo dose' }),
    ]);

    await service.dispatchDueReminders();

    expect(notifications.createOrReplaceScoped).toHaveBeenCalled();
    expect(dueIngress.ingest).not.toHaveBeenCalled();
  });

  it('uses a default label when reminder label is null', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ label: null }),
    ]);

    await service.dispatchDueReminders();

    expect(notifications.createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        title: 'Medication reminder',
        content: 'Time to take your medicine: Medication reminder',
      }),
      expect.anything(),
    );
  });

  // ── i18n ────────────────────────────────────────────────────────

  it('localizes reminder copy to English when profile locale is en', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({
        label: 'Morning dose',
        user: { profile: { timezone: null, locale: 'en' } },
      }),
    ]);

    await service.dispatchDueReminders();

    expect(i18n.t).toHaveBeenCalledWith('reminder.reminder_fallback_label', {
      lang: 'en',
    });
    expect(i18n.t).toHaveBeenCalledWith('reminder.reminder_due_content', {
      lang: 'en',
      args: { label: 'Morning dose' },
    });
    expect(notifications.createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        title: 'Morning dose',
        content: 'Time to take your medicine: Morning dose',
      }),
      expect.anything(),
    );
  });

  it('falls back to English when profile locale is null', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({
        label: null,
        user: { profile: { timezone: null, locale: null } },
      }),
    ]);

    await service.dispatchDueReminders();

    // 未设语言时兑 en（共享 resolveLocale）;此前这里单独兜 zh-CN,使「默认语言」
    // 在仓库里有两个方向相反的兑底。
    expect(i18n.t).toHaveBeenCalledWith('reminder.reminder_fallback_label', {
      lang: 'en',
    });
    expect(i18n.t).toHaveBeenCalledWith('reminder.reminder_due_content', {
      lang: 'en',
      args: { label: 'Medication reminder' },
    });
    expect(notifications.createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        title: 'Medication reminder',
        content: 'Time to take your medicine: Medication reminder',
      }),
      expect.anything(),
    );
  });

  it('falls back to English when profile locale is an empty string', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({
        label: null,
        user: { profile: { timezone: null, locale: '' } },
      }),
    ]);

    await service.dispatchDueReminders();

    // 空串与 null 同义(客户端「跟随系统」上传空串),走同一个兑底。
    expect(i18n.t).toHaveBeenCalledWith('reminder.reminder_fallback_label', {
      lang: 'en',
    });
    expect(i18n.t).toHaveBeenCalledWith('reminder.reminder_due_content', {
      lang: 'en',
      args: { label: 'Medication reminder' },
    });
    expect(notifications.createOrReplaceScoped).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        title: 'Medication reminder',
        content: 'Time to take your medicine: Medication reminder',
      }),
      expect.anything(),
    );
  });

  it('passes the reminder label as the interpolation arg', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ label: 'Breakfast dose' }),
    ]);

    await service.dispatchDueReminders();

    expect(i18n.t).toHaveBeenCalledWith('reminder.reminder_due_content', {
      lang: 'en',
      args: { label: 'Breakfast dose' },
    });
  });

  // ── Deduplication ───────────────────────────────────────────────

  it('skips dispatch when an in_app delivery record already exists', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);
    prisma.orm.UserReminderDelivery.first.mockResolvedValue({
      id: 'existing-delivery',
    });

    await service.dispatchDueReminders();

    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).not.toHaveBeenCalled();
    expect(notifications.createOrReplaceScoped).not.toHaveBeenCalled();
    expect(pushDelivery.sendToUser).not.toHaveBeenCalled();
  });

  // ── Multiple reminders ──────────────────────────────────────────

  it('dispatches multiple due reminders in a single tick', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ id: 'r1', userId: 'u1', label: 'Morning' }),
      buildReminderRow({ id: 'r2', userId: 'u2', label: 'Evening' }),
    ]);

    await service.dispatchDueReminders();

    // 每个提醒 = 1 条 in_app + 1 条 push（能力 unconfirmed 且未配置→failed）
    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).toHaveBeenCalledTimes(4);
    expect(notifications.createOrReplaceScoped).toHaveBeenCalledTimes(2);
  });

  // ── Timezone ─────────────────────────────────────────────────────

  it('respects user timezone for matching', async () => {
    // 2026-07-20T00:30:00Z = 20:30 previous day in America/New_York (UTC-4)
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({
        id: 'r-tz',
        userId: 'u-tz',
        scheduledHour: 20,
        scheduledMinute: 30,
        user: { profile: { timezone: 'America/New_York' } },
      }),
    ]);

    await service.dispatchDueReminders();

    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).toHaveBeenCalledTimes(2);
    expect(notifications.createOrReplaceScoped).toHaveBeenCalledTimes(1);
  });

  // ── Error handling ───────────────────────────────────────────────

  it('logs and returns when the database query fails', async () => {
    prisma.orm.UserReminder.all.mockRejectedValue(
      new Error('connection refused'),
    );

    await service.dispatchDueReminders();

    expect(prisma.orm.UserReminderDelivery.first).not.toHaveBeenCalled();
    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).not.toHaveBeenCalled();
  });

  it('logs and continues when a single dispatch fails', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ id: 'r-fail' }),
      buildReminderRow({ id: 'r-ok' }),
    ]);
    // First notification send fails, second succeeds — the first reminder
    // should be skipped (no delivery record) and the second should dispatch.
    notifications.createOrReplaceScoped
      .mockRejectedValueOnce(new Error('notify conflict'))
      .mockReturnValueOnce(okAsync({} as never));

    await service.dispatchDueReminders();

    // 只有第二个提醒写记录：1 条 in_app + 1 条 push
    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).toHaveBeenCalledTimes(2);
    expect(notifications.createOrReplaceScoped).toHaveBeenCalledTimes(2);
  });

  it('skips the delivery record when the notification write returns an Err', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ id: 'r-err' }),
    ]);
    notifications.createOrReplaceScoped.mockReturnValueOnce(
      errAsync(
        createDomainFailure({
          kind: 'internal',
          code: 'INTERNAL_ERROR',
        }),
      ),
    );

    await service.dispatchDueReminders();

    // Err → 不写任何投递记录（in_app/push 都没有），下一个 tick 重试。
    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).not.toHaveBeenCalled();
  });

  it('logs a structured warn (failure code + reminder/user context) and skips the delivery record on an Err', async () => {
    const warnSpy = vi
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ id: 'r-err-log' }),
    ]);
    notifications.createOrReplaceScoped.mockReturnValueOnce(
      errAsync(
        createDomainFailure({
          kind: 'conflict',
          code: 'RESOURCE_CONFLICT',
        }),
      ),
    );

    await service.dispatchDueReminders();

    // Err 路径不再静默：warn 日志携带 failure.code 与 reminder/user 上下文
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('code=RESOURCE_CONFLICT'),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('reminder=r-err-log'),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('user=user-1'),
    );
    // Err → 不写任何投递记录（in_app/push 都没有），下一个 tick 重试。
    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  // ── daysOfWeek edge cases ───────────────────────────────────────

  it('fires every day when daysOfWeek is null', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ daysOfWeek: null }),
    ]);

    await service.dispatchDueReminders();

    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).toHaveBeenCalledTimes(2);
  });

  it('fires when daysOfWeek includes the current weekday', async () => {
    // 2026-07-20 is Monday (weekday=1)
    prisma.orm.UserReminder.all.mockResolvedValue([
      buildReminderRow({ daysOfWeek: [1, 3, 5] }),
    ]);

    await service.dispatchDueReminders();

    expect(
      prisma.orm.UserReminderDelivery.createAndCount,
    ).toHaveBeenCalledTimes(2);
  });

  // ── Local capability gating ─────────────────────────────────────

  it('skips push entirely when local capability is active', async () => {
    cache.store.set('reminder:local-capability:user-1', 'active');
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);

    await service.dispatchDueReminders();

    expect(cache.get).toHaveBeenCalledWith('reminder:local-capability:user-1');
    expect(pushDelivery.sendToUser).not.toHaveBeenCalled();
    expect(pushWrites()).toHaveLength(0);
  });

  it('skips push entirely when local capability is disabled', async () => {
    cache.store.set('reminder:local-capability:user-1', 'disabled');
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);

    await service.dispatchDueReminders();

    expect(pushDelivery.sendToUser).not.toHaveBeenCalled();
    expect(pushWrites()).toHaveLength(0);
  });

  it('sends push when local capability is unconfirmed (cache miss)', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);
    pushDelivery.sendToUser.mockResolvedValue({ sent: true });

    await service.dispatchDueReminders();

    expect(pushDelivery.sendToUser).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        title: 'Morning dose',
        body: 'Time to take your medicine: Morning dose',
        data: { reminderId: 'reminder-1', action: 'medicine_reminder' },
      }),
    );
  });

  it('sends push when local capability is unavailable', async () => {
    cache.store.set('reminder:local-capability:user-1', 'unavailable');
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);
    pushDelivery.sendToUser.mockResolvedValue({ sent: true });

    await service.dispatchDueReminders();

    expect(pushDelivery.sendToUser).toHaveBeenCalledTimes(1);
  });

  it('continues with push when the capability cache read fails', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);
    cache.get.mockRejectedValue(new Error('redis down'));
    pushDelivery.sendToUser.mockResolvedValue({ sent: true });

    await service.dispatchDueReminders();

    // 缓存异常不中断 dispatch：按 unconfirmed 继续发 push
    expect(cache.get).toHaveBeenCalledWith('reminder:local-capability:user-1');
    expect(pushDelivery.sendToUser).toHaveBeenCalledTimes(1);
    expect(pushWrites()).toHaveLength(1);
    expect(prisma.orm.UserReminderDelivery.createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          channel: 'push',
          status: 'delivered',
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
      },
    );
  });

  // ── Local delivery row skips push ────────────────────────────────

  it('skips push when a local delivery row already exists', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);
    // 第一次 findFirst（in_app 去重）→ null；第二次（local 行）→ 已存在
    prisma.orm.UserReminderDelivery.first
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'local-delivery' });

    await service.dispatchDueReminders();

    expect(pushDelivery.sendToUser).not.toHaveBeenCalled();
    expect(pushWrites()).toHaveLength(0);
  });

  it('checks the local delivery row with a channel filter', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);

    await service.dispatchDueReminders();

    // 第一次 findFirst：in_app 去重（channel='in_app'）
    expect(prisma.orm.UserReminderDelivery.where).toHaveBeenNthCalledWith(1, {
      reminderId: 'reminder-1',
      scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
      channel: 'in_app',
    });
    // 第二次 findFirst：local 行检查（channel='local'）
    expect(prisma.orm.UserReminderDelivery.where).toHaveBeenNthCalledWith(2, {
      reminderId: 'reminder-1',
      scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
      channel: 'local',
    });
  });

  // ── Push result rows ─────────────────────────────────────────────

  it('writes a delivered push row when push succeeds', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);
    pushDelivery.sendToUser.mockResolvedValue({ sent: true });

    await service.dispatchDueReminders();

    expect(pushWrites()).toHaveLength(1);
    expect(prisma.orm.UserReminderDelivery.createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          userId: 'user-1',
          reminderId: 'reminder-1',
          channel: 'push',
          status: 'delivered',
          scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
          deliveredAt: expect.any(Date),
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
      },
    );
  });

  it('writes a failed push row with error message when push fails', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);
    pushDelivery.sendToUser.mockResolvedValue({
      sent: false,
      errorMessage: 'JPush unavailable',
    });

    await service.dispatchDueReminders();

    expect(pushWrites()).toHaveLength(1);
    expect(prisma.orm.UserReminderDelivery.createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          userId: 'user-1',
          reminderId: 'reminder-1',
          channel: 'push',
          status: 'failed',
          scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
          errorMessage: 'JPush unavailable',
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
      },
    );
  });

  it('writes a failed push row with human not-configured message when push is off', async () => {
    prisma.orm.UserReminder.all.mockResolvedValue([buildReminderRow()]);

    await service.dispatchDueReminders();

    expect(pushWrites()).toHaveLength(1);
    expect(prisma.orm.UserReminderDelivery.createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          channel: 'push',
          status: 'failed',
          errorMessage: expect.stringMatching(/not configured/i),
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
      },
    );
  });
});
