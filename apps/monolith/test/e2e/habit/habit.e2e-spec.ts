import request from 'supertest';
import {
  bearer,
  cleanupDatabase,
  createAccessToken,
  createTestApp,
  createTestUser,
  uniqueEmail,
  type E2eApp,
  type E2eTestContext,
} from '../../helpers/e2e-helpers.js';

const BASE = '/api/v1/habits';
const AUTH = 'Authorization';

describe('Habit API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await ctx.app.close();
  });

  async function tokenFor() {
    const user = await createTestUser(ctx.prisma, uniqueEmail('habit'));
    return {
      token: await createAccessToken(
        ctx.jwtService,
        ctx.configService,
        user.id,
        user.email,
      ),
    };
  }

  it('creates, lists, updates, checks in and deletes habits', async () => {
    const { token } = await tokenFor();
    const created = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(token))
      .send({ name: ' Drink water ', targetPerDay: 3 })
      .expect(201);
    const body = created.body as {
      id: string;
      name: string;
      targetPerDay: number;
      active: boolean;
    };
    expect(body.name).toBe('Drink water');
    expect(body.targetPerDay).toBe(3);

    const list = await request(app.getHttpServer())
      .get(`${BASE}?active=true`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect((list.body as { total: number }).total).toBe(1);

    await request(app.getHttpServer())
      .patch(`${BASE}/${body.id}`)
      .set(AUTH, bearer(token))
      .send({ active: false, targetPerDay: 2 })
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({ active: false, targetPerDay: 2 });
      });

    await request(app.getHttpServer())
      .put(`${BASE}/${body.id}/checkins/2026-06-18`)
      .set(AUTH, bearer(token))
      .send({ count: 2 })
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({ count: 2, date: '2026-06-18' });
      });
    await request(app.getHttpServer())
      .put(`${BASE}/${body.id}/checkins/2026-06-18`)
      .set(AUTH, bearer(token))
      .send({ count: 3 })
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({ count: 3 });
      });

    const checkins = await request(app.getHttpServer())
      .get(`${BASE}/checkins?from=2026-06-01&to=2026-06-30`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect((checkins.body as { total: number }).total).toBe(1);

    await request(app.getHttpServer())
      .put(`${BASE}/${body.id}/checkins/2026-06-18`)
      .set(AUTH, bearer(token))
      .send({ count: 0 })
      .expect(200);
    const cleared = await request(app.getHttpServer())
      .get(`${BASE}/checkins?from=2026-06-01&to=2026-06-30`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect((cleared.body as { total: number }).total).toBe(0);

    await request(app.getHttpServer())
      .delete(`${BASE}/${body.id}`)
      .set(AUTH, bearer(token))
      .expect(204);
    await request(app.getHttpServer())
      .get(`${BASE}/${body.id}`)
      .set(AUTH, bearer(token))
      .expect(404);
  });

  it('enforces ownership and validates inputs', async () => {
    const owner = await tokenFor();
    const other = await tokenFor();
    const created = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send({ name: 'Walk' })
      .expect(201);
    const id = (created.body as { id: string }).id;

    for (const method of ['get', 'patch', 'delete'] as const) {
      await request(app.getHttpServer())
        [method](`${BASE}/${id}`)
        .set(AUTH, bearer(other.token))
        .send(method === 'patch' ? { active: false } : undefined)
        .expect(404);
    }
    await request(app.getHttpServer())
      .put(`${BASE}/${id}/checkins/2026-06-18`)
      .set(AUTH, bearer(other.token))
      .send({ count: 1 })
      .expect(404);
    await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send({ name: '' })
      .expect(400);
    await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send({ name: 'x', targetPerDay: 0 })
      .expect(400);
    await request(app.getHttpServer())
      .put(`${BASE}/${id}/checkins/2026-06-18`)
      .set(AUTH, bearer(owner.token))
      .send({ count: 1000 })
      .expect(400);
    await request(app.getHttpServer())
      .get(`${BASE}/checkins?from=2026-06-30&to=2026-06-01`)
      .set(AUTH, bearer(owner.token))
      .expect(400);
    await request(app.getHttpServer())
      .get(`${BASE}?limit=101`)
      .set(AUTH, bearer(owner.token))
      .expect(400);
  });
});
