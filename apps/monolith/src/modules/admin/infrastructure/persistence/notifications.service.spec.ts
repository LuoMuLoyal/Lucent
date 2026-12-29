import { errAsync, okAsync } from '../../../../common/result/index.js';
import type { PrismaService } from '../../../../prisma/index.js';
import type { AuditLogService } from '../../../audit-log/index.js';
import type {
  NotificationsService,
  PushDeliveryService,
} from '../../../notifications/index.js';
import { AdminNotificationsService } from './notifications.service.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    offset: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.offset.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  return collection;
}

describe('AdminNotificationsService', () => {
  function buildService() {
    const user = buildCollection();
    const adminNotificationBatch = buildCollection();
    adminNotificationBatch.create.mockResolvedValue({ id: 'b1' });
    const adminPushDelivery = buildCollection();
    adminPushDelivery.create.mockResolvedValue({ id: 'd1' });
    const prisma = {
      orm: {
        User: user,
        AdminNotificationBatch: adminNotificationBatch,
        AdminPushDelivery: adminPushDelivery,
      },
    } as unknown as PrismaService;
    const notifications = { create: vi.fn() };
    const pushDelivery = { sendToUser: vi.fn() };
    const audit = { log: vi.fn().mockReturnValue(okAsync(undefined)) };
    const service = new AdminNotificationsService(
      prisma,
      notifications as unknown as NotificationsService,
      pushDelivery as unknown as PushDeliveryService,
      audit as unknown as AuditLogService,
    );
    return {
      service,
      user,
      notifications,
      pushDelivery,
      audit,
      prisma,
      adminNotificationBatch,
      adminPushDelivery,
    };
  }

  const base = {
    userIds: ['u1'],
    title: 'Maintenance',
    content: 'Service restarts at 02:00 UTC',
    push: false,
  };

  it('creates an in-app system announcement and audits the broadcast', async () => {
    const { service, user, notifications, pushDelivery, audit } =
      buildService();
    user.all.mockResolvedValue([{ id: 'u1' }]);
    notifications.create.mockReturnValue(okAsync({ id: 'n1' }));

    const result = await service.send('actor-1', base);

    expect(notifications.create).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        type: 'system_announcement',
        title: 'Maintenance',
      }),
    );
    expect(pushDelivery.sendToUser).not.toHaveBeenCalled();
    expect(result.results[0]).toMatchObject({
      notificationId: 'n1',
      inApp: 'created',
      push: 'skipped',
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin.notifications.send',
        metadata: expect.objectContaining({ recipientCount: 1, created: 1 }),
      }),
    );
  });

  it('rejects the whole batch when a recipient is missing', async () => {
    const { service, user, notifications } = buildService();
    user.all.mockResolvedValue([]);

    await expect(service.send('actor-1', base)).rejects.toMatchObject({
      status: 404,
    });
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('keeps processing after one in-app write fails', async () => {
    const { service, user, notifications } = buildService();
    user.all.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
    notifications.create
      .mockReturnValueOnce(errAsync({ code: 'INTERNAL' }))
      .mockReturnValueOnce(okAsync({ id: 'n2' }));

    const result = await service.send('actor-1', {
      ...base,
      userIds: ['u1', 'u2'],
    });

    expect(result.results[0]).toMatchObject({ inApp: 'failed' });
    expect(result.results[1]).toMatchObject({
      notificationId: 'n2',
      inApp: 'created',
    });
  });

  it('distinguishes unconfigured push from a failed push', async () => {
    const { service, user, notifications, pushDelivery } = buildService();
    user.all.mockResolvedValue([{ id: 'u1' }]);
    notifications.create.mockReturnValue(okAsync({ id: 'n1' }));
    pushDelivery.sendToUser
      .mockResolvedValueOnce({
        sent: false,
        errorCode: 'push_not_configured',
        errorMessage:
          'Push notifications are not configured on this deployment.',
      })
      .mockResolvedValueOnce({
        sent: false,
        errorCode: 'push_failed',
        errorMessage: 'provider down',
      });

    const first = await service.send('actor-1', { ...base, push: true });
    expect(first.results[0]).toMatchObject({ push: 'not_configured' });

    const second = await service.send('actor-1', { ...base, push: true });
    expect(second.results[0]).toMatchObject({
      push: 'failed',
      error: 'provider down',
    });
  });

  it('records one push delivery per recipient with the push outcome', async () => {
    const { service, user, notifications, pushDelivery, adminPushDelivery } =
      buildService();
    user.all.mockResolvedValue([{ id: 'u1' }]);
    notifications.create.mockReturnValue(okAsync({ id: 'n1' }));
    pushDelivery.sendToUser.mockResolvedValue({ sent: false, errorMessage: 'boom' });

    await service.send('actor-1', { ...base, push: true });

    expect(adminPushDelivery.create).toHaveBeenCalledWith(
      expect.objectContaining({
        batchId: 'b1',
        userId: 'u1',
        notificationId: 'n1',
        status: 'failed',
        errorMessage: 'boom',
      }),
    );
  });

  describe('push delivery retry', () => {
    it('retries a failed delivery and increments attempts', async () => {
      const { service, pushDelivery, adminPushDelivery, audit } = buildService();
      adminPushDelivery.first.mockResolvedValue({
        id: 'd1',
        batchId: 'b1',
        userId: 'u1',
        status: 'failed',
        errorMessage: 'boom',
        batch: { title: 'Maintenance', content: 'Restart', action: null },
      });
      adminPushDelivery.updateFirst.mockResolvedValue({
        id: 'd1',
        status: 'sent',
        attempts: 2,
        errorMessage: null,
      });
      pushDelivery.sendToUser.mockResolvedValue({ sent: true });

      const result = await service.retryDelivery('actor-1', 'd1');

      expect(pushDelivery.sendToUser).toHaveBeenCalledWith('u1', {
        title: 'Maintenance',
        body: 'Restart',
        data: { action: 'system_announcement' },
      });
      expect(adminPushDelivery.where).toHaveBeenCalledWith({ id: 'd1' });
      const update = adminPushDelivery.updateFirst.mock.calls[0]?.[0] as (
        row: { attempts: number },
        helpers: { fns: { raw: vi.Mock } },
      ) => Record<string, unknown>;
      const raw = vi.fn(() => ({
        returns: vi.fn(() => ({ increment: true })),
      }));
      const data = update({ attempts: 1 }, { fns: { raw } });
      expect(raw).toHaveBeenCalled();
      expect(data).toEqual(
        expect.objectContaining({
          status: 'sent',
          attempts: { increment: true },
          errorMessage: null,
        }),
      );
      expect(result).toEqual({
        id: 'd1',
        status: 'sent',
        attempts: 2,
        errorMessage: null,
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'admin.notifications.push.retry',
          resourceType: 'admin_push_delivery',
          resourceId: 'd1',
        }),
      );
    });

    it('refuses to retry sent or not-configured deliveries', async () => {
      const { service, pushDelivery, adminPushDelivery } = buildService();
      for (const status of ['sent', 'not_configured', 'skipped']) {
        adminPushDelivery.first.mockResolvedValue({
          id: 'd1',
          batchId: 'b1',
          userId: 'u1',
          status,
          batch: { title: 't', content: 'c', action: null },
        });
        await expect(service.retryDelivery('actor-1', 'd1')).rejects.toMatchObject({
          status: 400,
        });
      }
      expect(pushDelivery.sendToUser).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown delivery', async () => {
      const { service, adminPushDelivery } = buildService();
      adminPushDelivery.first.mockResolvedValue(null);
      await expect(service.retryDelivery('actor-1', 'missing')).rejects.toMatchObject({
        status: 404,
      });
    });

    it('lists deliveries with the joined user email and batch title', async () => {
      const { service, adminPushDelivery } = buildService();
      adminPushDelivery.all.mockResolvedValue([
        {
          id: 'd1',
          batchId: 'b1',
          userId: 'u1',
          notificationId: 'n1',
          status: 'failed',
          errorMessage: 'boom',
          attempts: 1,
          lastAttemptAt: new Date('2026-12-15T10:00:00.000Z'),
          createdAt: new Date('2026-12-15T09:00:00.000Z'),
          user: { email: 'u1@example.com' },
          batch: { title: 'Maintenance' },
        },
      ]);
      adminPushDelivery.aggregate.mockResolvedValue({ n: 1 });

      const result = await service.listDeliveries({
        page: 1,
        limit: 25,
        status: 'failed',
      });

      expect(adminPushDelivery.where).toHaveBeenCalledWith({
        status: 'failed',
      });
      expect(result).toMatchObject({
        total: 1,
        page: 1,
        limit: 25,
        items: [
          {
            id: 'd1',
            userEmail: 'u1@example.com',
            title: 'Maintenance',
            status: 'failed',
          },
        ],
      });
    });
  });
});
