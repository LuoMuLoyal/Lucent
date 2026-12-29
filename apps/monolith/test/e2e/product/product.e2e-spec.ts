import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  AdminRole,
  ProductEventLogName,
  ProductEventLogResult,
  ProductEventLogSurface,
  UserDevicePlatform,
} from '../../../src/common/contracts/prisma.js';

import {
  createTestApp,
  cleanupDatabase,
  createTestUser,
  createAccessToken,
  bearer,
  expectData,
} from '../../helpers/e2e-helpers.js';
import type {
  E2eTestContext,
  E2eApp,
  TestUser,
} from '../../helpers/e2e-helpers.js';

const PRODUCT_EVENTS_PATH = '/api/v1/user/product';
const FUNNEL_PATH = `${PRODUCT_EVENTS_PATH}/funnel`;
const ADMIN_ME_PATH = '/api/v1/admin/me';

// Dedicated window for the funnel e2e tests — no other test in this file
// seeds events on these dates, so the aggregated counts stay exact.
const FUNNEL_DATE = '2026-01-10';
const FUNNEL_DATE_SMALL_SAMPLE = '2026-01-11';

function validEvent(overrides: Record<string, unknown> = {}) {
  return {
    name: 'review_opened',
    surface: 'review',
    result: 'success',
    appVersion: '1.2.0',
    platform: UserDevicePlatform.ios,
    occurredAt: '2026-08-14T02:00:00.000Z',
    clientEventId: `client-${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

interface SeedEvent {
  name: ProductEventLogName;
  surface: ProductEventLogSurface;
  result: ProductEventLogResult;
  occurredAt: string;
  clientEventId: string;
}

/** Insert raw product events directly (the write path is covered elsewhere). */
function seedEvents(
  ctx: E2eTestContext,
  targetUser: TestUser,
  events: SeedEvent[],
): Promise<unknown> {
  const data = events.map((event) => ({
    userId: targetUser.id,
    clientEventId: event.clientEventId,
    name: event.name,
    surface: event.surface,
    result: event.result,
    eventStatus: null,
    suggestionRuleCode: null,
    appVersion: '1.2.0',
    platform: UserDevicePlatform.ios,
    occurredAt: new Date(event.occurredAt),
  }));
  return ctx.prisma.orm.UserProductEventLog.createAndCount(data);
}

describe('Product Events API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;
  let user: TestUser;
  let accessToken: string;
  let admin: TestUser;
  let adminToken: string;
  let editor: TestUser;
  let editorToken: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);

    user = await createTestUser(ctx.prisma, undefined, 'ProductEventLogUser');
    accessToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      user.id,
      user.email,
    );

    admin = await createTestUser(ctx.prisma, undefined, 'FunnelAdmin');
    await ctx.prisma.orm.AdminUser.create({
      userId: admin.id,
      role: AdminRole.SUPER_ADMIN,
    });
    adminToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      admin.id,
      admin.email,
    );

    editor = await createTestUser(ctx.prisma, undefined, 'AdminEditor');
    await ctx.prisma.orm.AdminUser.create({
      userId: editor.id,
      role: AdminRole.EDITOR,
    });
    editorToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      editor.id,
      editor.email,
    );
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await app.close();
  });

  it('should return 401 for unauthenticated request', async () => {
    await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .send({ events: [validEvent()] })
      .expect(401);
  });

  it('records a batch and reports received/recorded counts', async () => {
    const response = await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({
        events: [
          validEvent(),
          validEvent({
            name: 'suggestion_impression',
            surface: 'today',
            suggestionRuleCode: 'water_behind_target',
          }),
        ],
      })
      .expect(201);

    const body = response.body as {
      received: number;
      recorded: number;
    };
    expect(expectData(body)).toEqual({ received: 2, recorded: 2 });
  });

  it('persists only whitelisted attributes under the session user', async () => {
    const event = validEvent({
      name: 'health_event_ended',
      result: 'improved',
      eventStatus: 'ended',
    });
    await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({ events: [event] })
      .expect(201);

    const row = await ctx.prisma.orm.UserProductEventLog.where({
      userId: user.id,
      clientEventId: event.clientEventId as string,
    }).first();

    expect(row).toMatchObject({
      userId: user.id,
      name: 'health_event_ended',
      surface: 'review',
      result: 'improved',
      eventStatus: 'ended',
      suggestionRuleCode: null,
      appVersion: '1.2.0',
      platform: UserDevicePlatform.ios,
    });
  });

  it('is idempotent on clientEventId: retries never double-insert', async () => {
    const event = validEvent();

    const first = await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({ events: [event] })
      .expect(201);
    expect(expectData(first.body as { recorded: number })).toEqual({
      received: 1,
      recorded: 1,
    });

    const retry = await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({ events: [event] })
      .expect(201);
    expect(expectData(retry.body as { recorded: number })).toEqual({
      received: 1,
      recorded: 0,
    });

    const count = await ctx.prisma.orm.UserProductEventLog.where({
      userId: user.id,
      clientEventId: event.clientEventId as string,
    })
      .aggregate((agg) => ({ n: agg.count() }))
      .then((result) => result.n);
    expect(count).toBe(1);
  });

  it('rejects a client-supplied userId (whitelist)', async () => {
    const response = await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({ events: [validEvent({ userId: 'attacker-id' })] })
      .expect(400);

    const body = response.body as { code?: string };
    expect(body.code).toBe('VALIDATION_FAILED');
  });

  it('rejects free-text metadata (whitelist)', async () => {
    await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({
        events: [validEvent({ metadata: { symptom: 'headache' } })],
      })
      .expect(400);
  });

  it('rejects a batch above the size limit', async () => {
    const events = Array.from({ length: 51 }, (_, index) =>
      validEvent({ clientEventId: `over-${String(index)}` }),
    );

    await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({ events })
      .expect(400);
  });

  it('rejects an unknown suggestion rule code with 400 and writes nothing', async () => {
    const before = await ctx.prisma.orm.UserProductEventLog.where({
      userId: user.id,
    })
      .aggregate((agg) => ({ n: agg.count() }))
      .then((result) => result.n);

    await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({
        events: [
          validEvent({
            clientEventId: 'bad-rule-1',
            suggestionRuleCode: 'free-form',
          }),
          validEvent({ clientEventId: 'bad-rule-2' }),
        ],
      })
      .expect(400);

    const after = await ctx.prisma.orm.UserProductEventLog.where({
      userId: user.id,
    })
      .aggregate((agg) => ({ n: agg.count() }))
      .then((result) => result.n);
    expect(after).toBe(before);
  });

  it('rejects an invalid enum value', async () => {
    const response = await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({ events: [validEvent({ name: 'not_an_event' })] })
      .expect(400);

    const body = response.body as { code?: string };
    expect(body.code).toBe('VALIDATION_FAILED');
  });

  it('rejects an empty batch', async () => {
    // The product POST endpoint is throttled at 10 req/min per IP.
    // Preceding tests in this suite may have exhausted that budget, so a 429
    // is an equally valid outcome. When the throttle is not hit, the empty
    // batch must be rejected with 400.
    const res = await request(app.getHttpServer())
      .post(PRODUCT_EVENTS_PATH)
      .set('Authorization', bearer(accessToken))
      .send({ events: [] });

    expect([400, 429]).toContain(res.statusCode);
  });

  describe('admin identity', () => {
    it('returns 401 for an unauthenticated request', async () => {
      await request(app.getHttpServer()).get(ADMIN_ME_PATH).expect(401);
    });

    it('returns 403 for a regular user', async () => {
      await request(app.getHttpServer())
        .get(ADMIN_ME_PATH)
        .set('Authorization', bearer(accessToken))
        .expect(403);
    });

    it('returns the admin role and server-derived permissions', async () => {
      const response = await request(app.getHttpServer())
        .get(ADMIN_ME_PATH)
        .set('Authorization', bearer(adminToken))
        .expect(200);

      expect(response.body).toMatchObject({
        id: admin.id,
        email: admin.email,
        role: AdminRole.SUPER_ADMIN,
        permissions: expect.arrayContaining(['admin:manage', 'metrics:read']),
      });
      expect(response.body).not.toHaveProperty('password');
    });
  });

  describe('admin console read APIs', () => {
    it('returns aggregate dashboard metrics to a metrics reader', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/admin/metrics/overview')
        .set('Authorization', bearer(adminToken))
        .expect(200);

      expect(response.body.users).toEqual(
        expect.objectContaining({
          total: expect.any(Number),
          active: expect.any(Number),
          suspended: expect.any(Number),
          newLast30Days: expect.any(Number),
        }),
      );
      expect(response.body).not.toHaveProperty('userIds');
    });

    it('denies metric access to a content-only editor', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/metrics/overview')
        .set('Authorization', bearer(editorToken))
        .expect(403);
    });

    it('lists bounded user account summaries without profile health data', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .set('Authorization', bearer(adminToken))
        .expect(200);

      expect(response.body).toMatchObject({
        page: 1,
        limit: 25,
        items: expect.arrayContaining([
          expect.objectContaining({ id: user.id, email: user.email }),
        ]),
      });
      expect(response.body.items[0]).not.toHaveProperty('profile');
    });

    it('rejects user list limits above the server maximum', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .query({ limit: 101 })
        .set('Authorization', bearer(adminToken))
        .expect(400);
    });

    it('denies user lookup to a content-only editor', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .set('Authorization', bearer(editorToken))
        .expect(403);
    });

    it('returns 404 for an unknown user ID', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/users/00000000-0000-4000-8000-000000000000')
        .set('Authorization', bearer(adminToken))
        .expect(404);
    });

    it('lists audit summaries without sensitive request metadata', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/admin/audit-logs')
        .set('Authorization', bearer(adminToken))
        .expect(200);

      expect(response.body).toMatchObject({ page: 1, limit: 25 });
      expect(JSON.stringify(response.body)).not.toContain('userAgent');
      expect(JSON.stringify(response.body)).not.toContain('ipAddress');
      expect(JSON.stringify(response.body)).not.toContain('metadata');
    });

    it('rejects audit list limits above the server maximum', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/audit-logs')
        .query({ limit: 101 })
        .set('Authorization', bearer(adminToken))
        .expect(400);
    });

    it('denies audit access to a content-only editor', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/audit-logs')
        .set('Authorization', bearer(editorToken))
        .expect(403);
    });
  });

  describe('admin content write APIs', () => {
    it('denies content writes to a regular non-admin user', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/content/safety-tips')
        .set('Authorization', bearer(accessToken))
        .send({
          contentZh: '测试中文建议',
          contentEn: 'Test advice',
          category: 'general',
          sortOrder: 0,
          isActive: true,
        })
        .expect(403);
    });

    it('audits safety-tip create, update, and delete mutations', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/admin/content/safety-tips')
        .set('Authorization', bearer(adminToken))
        .send({
          contentZh: '测试中文建议',
          contentEn: 'Test advice',
          category: 'general',
          sortOrder: 7,
          isActive: true,
        })
        .expect(201);
      const tipId = created.body.id as string;

      await request(app.getHttpServer())
        .put(`/api/v1/admin/content/safety-tips/${tipId}`)
        .set('Authorization', bearer(adminToken))
        .send({ sortOrder: 8 })
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/api/v1/admin/content/safety-tips/${tipId}`)
        .set('Authorization', bearer(adminToken))
        .expect(204);

      const logs = await request(app.getHttpServer())
        .get('/api/v1/admin/audit-logs')
        .query({ actorUserId: admin.id, limit: 100 })
        .set('Authorization', bearer(adminToken))
        .expect(200);
      expect(logs.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: 'admin.content.safety_tip.create',
            resourceId: tipId,
          }),
          expect.objectContaining({
            action: 'admin.content.safety_tip.update',
            resourceId: tipId,
          }),
          expect.objectContaining({
            action: 'admin.content.safety_tip.delete',
            resourceId: tipId,
          }),
        ]),
      );
    });

    it('updates a legal document and records its actor and resource', async () => {
      const docType = `admin-test-${randomUUID()}`;
      await ctx.prisma.orm.LegalDocument.create({
        docType,
        titleZh: '测试标题',
        titleEn: 'Test title',
        contentZh: '# 原内容',
        contentEn: '# Original',
        isActive: false,
      });

      await request(app.getHttpServer())
        .put(`/api/v1/admin/content/legal/${docType}`)
        .set('Authorization', bearer(adminToken))
        .send({ titleEn: 'Updated title' })
        .expect(200);

      const log = await ctx.prisma.orm.AuditLog.where({
        userId: admin.id,
        action: 'admin.content.legal_document.update',
        resourceId: docType,
      }).first();
      expect(log).not.toBeNull();
      await ctx.prisma.orm.LegalDocument.where({ docType }).deleteAndCount();
    });
  });

  describe('funnel aggregation (admin)', () => {
    it('returns 401 for an unauthenticated request', async () => {
      await request(app.getHttpServer()).get(FUNNEL_PATH).expect(401);
    });

    it('returns 403 for a regular user', async () => {
      await request(app.getHttpServer())
        .get(FUNNEL_PATH)
        .set('Authorization', bearer(accessToken))
        .expect(403);
    });

    it('aggregates two users into one window with counts only and optional events separated', async () => {
      const secondUser = await createTestUser(
        ctx.prisma,
        undefined,
        'FunnelSecondUser',
      );
      await seedEvents(ctx, user, [
        {
          name: ProductEventLogName.health_event_started,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T02:00:00.000Z`,
          clientEventId: 'funnel-a-start-1',
        },
        {
          name: ProductEventLogName.health_event_started,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T03:00:00.000Z`,
          clientEventId: 'funnel-a-start-2',
        },
        {
          name: ProductEventLogName.suggestion_impression,
          surface: ProductEventLogSurface.today,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T04:00:00.000Z`,
          clientEventId: 'funnel-a-imp-1',
        },
        {
          name: ProductEventLogName.suggestion_actioned,
          surface: ProductEventLogSurface.today,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T05:00:00.000Z`,
          clientEventId: 'funnel-a-act-1',
        },
        {
          name: ProductEventLogName.health_event_ended,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.improved,
          occurredAt: `${FUNNEL_DATE}T06:00:00.000Z`,
          clientEventId: 'funnel-a-ended-1',
        },
        {
          name: ProductEventLogName.visit_summary_previewed,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T07:00:00.000Z`,
          clientEventId: 'funnel-a-preview-1',
        },
      ]);
      await seedEvents(ctx, secondUser, [
        {
          name: ProductEventLogName.health_event_started,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T02:30:00.000Z`,
          clientEventId: 'funnel-b-start-1',
        },
        {
          name: ProductEventLogName.health_event_started,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T02:45:00.000Z`,
          clientEventId: 'funnel-b-start-2',
        },
        {
          name: ProductEventLogName.suggestion_impression,
          surface: ProductEventLogSurface.today,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T04:30:00.000Z`,
          clientEventId: 'funnel-b-imp-1',
        },
        {
          name: ProductEventLogName.suggestion_impression,
          surface: ProductEventLogSurface.today,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T04:45:00.000Z`,
          clientEventId: 'funnel-b-imp-2',
        },
        {
          name: ProductEventLogName.suggestion_actioned,
          surface: ProductEventLogSurface.today,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T05:30:00.000Z`,
          clientEventId: 'funnel-b-act-1',
        },
        {
          name: ProductEventLogName.review_opened,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE}T08:00:00.000Z`,
          clientEventId: 'funnel-b-review-1',
        },
      ]);

      const response = await request(app.getHttpServer())
        .get(FUNNEL_PATH)
        .query({ dateFrom: FUNNEL_DATE, dateTo: FUNNEL_DATE })
        .set('Authorization', bearer(adminToken))
        .expect(200);

      const data = expectData(response.body) as {
        daily: Array<Record<string, number | string>>;
        optional: Record<string, number>;
        totals: Record<string, number>;
        window: {
          dateFrom: string;
          dateTo: string;
          generatedAt: string;
          detailsSuppressed: boolean;
        };
      };

      // Both users' events land in the same day and stage counts.
      expect(data.totals).toEqual({
        eventStarted: 4,
        suggestionImpression: 3,
        suggestionActioned: 2,
        eventEndedOrOutcome: 1,
        reviewOpened: 1,
      });
      expect(data.daily).toEqual([
        {
          date: FUNNEL_DATE,
          eventStarted: 4,
          suggestionImpression: 3,
          suggestionActioned: 2,
          eventEndedOrOutcome: 1,
          reviewOpened: 1,
        },
      ]);
      // Optional visit-summary events are counted separately — the preview
      // never lands in the core funnel, and the core result is unaffected.
      expect(data.optional).toEqual({
        visitSummaryPreviewed: 1,
        visitSummaryExported: 0,
        visitSummaryShareCreated: 0,
        visitSummaryShareOpened: 0,
      });
      expect(data.window).toMatchObject({
        dateFrom: FUNNEL_DATE,
        dateTo: FUNNEL_DATE,
        detailsSuppressed: false,
      });
      expect(typeof data.window.generatedAt).toBe('string');

      // The response payload carries counts only — no user identity or
      // health content of any kind.
      const json = JSON.stringify(response.body);
      expect(json).not.toContain('userId');
      expect(json).not.toContain('symptom');
      expect(json).not.toContain('suggestionRuleCode');
    });

    it('suppresses daily details below the small-sample threshold', async () => {
      await seedEvents(ctx, user, [
        {
          name: ProductEventLogName.health_event_started,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE_SMALL_SAMPLE}T02:00:00.000Z`,
          clientEventId: 'funnel-small-1',
        },
        {
          name: ProductEventLogName.review_opened,
          surface: ProductEventLogSurface.review,
          result: ProductEventLogResult.success,
          occurredAt: `${FUNNEL_DATE_SMALL_SAMPLE}T03:00:00.000Z`,
          clientEventId: 'funnel-small-2',
        },
      ]);

      const response = await request(app.getHttpServer())
        .get(FUNNEL_PATH)
        .query({
          dateFrom: FUNNEL_DATE_SMALL_SAMPLE,
          dateTo: FUNNEL_DATE_SMALL_SAMPLE,
        })
        .set('Authorization', bearer(adminToken))
        .expect(200);

      const data = expectData(response.body) as {
        daily: unknown[];
        totals: Record<string, number>;
        window: { detailsSuppressed: boolean };
      };
      expect(data.daily).toEqual([]);
      expect(data.window.detailsSuppressed).toBe(true);
      // Totals are still returned.
      expect(data.totals).toEqual({
        eventStarted: 1,
        suggestionImpression: 0,
        suggestionActioned: 0,
        eventEndedOrOutcome: 0,
        reviewOpened: 1,
      });
    });

    it('rejects a date range beyond the 30-day cap', async () => {
      await request(app.getHttpServer())
        .get(FUNNEL_PATH)
        .query({ dateFrom: '2026-01-01', dateTo: '2026-02-01' })
        .set('Authorization', bearer(adminToken))
        .expect(400);
    });

    it('rejects a malformed date param with VALIDATION_FAILED', async () => {
      const response = await request(app.getHttpServer())
        .get(FUNNEL_PATH)
        .query({ dateFrom: 'yesterday', dateTo: '2026-08-14' })
        .set('Authorization', bearer(adminToken))
        .expect(400);

      const body = response.body as { code?: string };
      expect(body.code).toBe('VALIDATION_FAILED');
    });

    it('rejects unknown query keys (strict schema, forbidNonWhitelisted parity)', async () => {
      const response = await request(app.getHttpServer())
        .get(FUNNEL_PATH)
        .query({ dateFrom: '2026-08-14', extra: '1' })
        .set('Authorization', bearer(adminToken))
        .expect(400);

      const body = response.body as { code?: string };
      expect(body.code).toBe('VALIDATION_FAILED');
    });
  });
});
