import request from 'supertest';
import { AdminRole } from '#generated/prisma/client.js';
import {
  bearer,
  cleanupDatabase,
  createAccessToken,
  createTestApp,
  createTestUser,
  uniqueEmail,
} from '../../helpers/e2e-helpers.js';
import type { E2eApp, E2eTestContext, TestUser } from '../../helpers/e2e-helpers.js';

const SEND_PATH = '/api/v1/admin/notifications/send';

describe('Admin notifications API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;
  let opsAdmin: TestUser;
  let opsToken: string;
  let editorToken: string;
  let recipient: TestUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);

    opsAdmin = await createTestUser(ctx.prisma, uniqueEmail('notify-ops'), 'Ops');
    await ctx.prisma.adminUser.create({
      data: { userId: opsAdmin.id, role: AdminRole.ADMIN },
    });
    opsToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      opsAdmin.id,
      opsAdmin.email,
    );
    const editor = await createTestUser(ctx.prisma, uniqueEmail('notify-editor'), 'Editor');
    await ctx.prisma.adminUser.create({
      data: { userId: editor.id, role: AdminRole.EDITOR },
    });
    editorToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      editor.id,
      editor.email,
    );
    recipient = await createTestUser(ctx.prisma, uniqueEmail('notify-target'), 'Target');
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await app.close();
  });

  const body = (userIds: string[]) => ({
    userIds,
    title: 'Maintenance window',
    content: 'The service restarts at 02:00 UTC.',
    push: false,
  });

  it('returns 401 without a token', async () => {
    await request(app.getHttpServer()).post(SEND_PATH).send(body([recipient.id])).expect(401);
  });

  it('returns 403 for an editor without ops:write', async () => {
    await request(app.getHttpServer())
      .post(SEND_PATH)
      .set('Authorization', bearer(editorToken))
      .send(body([recipient.id]))
      .expect(403);
  });

  it('creates a system announcement and writes an audit entry', async () => {
    const response = await request(app.getHttpServer())
      .post(SEND_PATH)
      .set('Authorization', bearer(opsToken))
      .send(body([recipient.id]))
      .expect(201);

    expect(response.body.results).toEqual([
      expect.objectContaining({
        userId: recipient.id,
        inApp: 'created',
        push: 'skipped',
      }),
    ]);
    const notification = await ctx.prisma.userNotification.findUnique({
      where: { id: response.body.results[0].notificationId as string },
    });
    expect(notification).toMatchObject({
      userId: recipient.id,
      type: 'system_announcement',
      title: 'Maintenance window',
    });
    const audit = await ctx.prisma.auditLog.findFirst({
      where: { action: 'admin.notifications.send', userId: opsAdmin.id },
    });
    expect(audit?.resourceType).toBe('notification');
  });

  it('returns 404 when any recipient is unknown and writes nothing', async () => {
    const before = await ctx.prisma.userNotification.count();
    await request(app.getHttpServer())
      .post(SEND_PATH)
      .set('Authorization', bearer(opsToken))
      .send(body([recipient.id, '00000000-0000-4000-8000-000000000000']))
      .expect(404);
    expect(await ctx.prisma.userNotification.count()).toBe(before);
  });

  it('rejects a batch larger than 100 recipients', async () => {
    const many = Array.from({ length: 101 }, (_, index) =>
      `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    );
    await request(app.getHttpServer())
      .post(SEND_PATH)
      .set('Authorization', bearer(opsToken))
      .send(body(many))
      .expect(400);
  });
});
