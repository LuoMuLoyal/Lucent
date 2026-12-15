import { errAsync, okAsync } from '../../../../common/result/index.js';
import type { PrismaService } from '../../../../prisma/index.js';
import type { AuditLogService } from '../../../audit-log/index.js';
import type {
  NotificationsService,
  PushDeliveryService,
} from '../../../notifications/index.js';
import { AdminNotificationsService } from './notifications.service.js';

describe('AdminNotificationsService', () => {
  function buildService() {
    const user = { findMany: vi.fn() };
    const prisma = { user } as unknown as PrismaService;
    const notifications = { create: vi.fn() };
    const pushDelivery = { sendToUser: vi.fn() };
    const audit = { log: vi.fn().mockReturnValue(okAsync(undefined)) };
    const service = new AdminNotificationsService(
      prisma,
      notifications as unknown as NotificationsService,
      pushDelivery as unknown as PushDeliveryService,
      audit as unknown as AuditLogService,
    );
    return { service, user, notifications, pushDelivery, audit };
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
    user.findMany.mockResolvedValue([{ id: 'u1' }]);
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
    user.findMany.mockResolvedValue([]);

    await expect(service.send('actor-1', base)).rejects.toMatchObject({
      status: 404,
    });
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('keeps processing after one in-app write fails', async () => {
    const { service, user, notifications } = buildService();
    user.findMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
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
    user.findMany.mockResolvedValue([{ id: 'u1' }]);
    notifications.create.mockReturnValue(okAsync({ id: 'n1' }));
    pushDelivery.sendToUser
      .mockResolvedValueOnce({
        sent: false,
        errorMessage: 'push_not_configured',
      })
      .mockResolvedValueOnce({
        sent: false,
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
});
