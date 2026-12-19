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

const BASE = '/api/v1/cycle';
const AUTH = 'Authorization';

describe('Cycle API (e2e)', () => {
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
    const user = await createTestUser(ctx.prisma, uniqueEmail('cycle'));
    return {
      user,
      token: await createAccessToken(
        ctx.jwtService,
        ctx.configService,
        user.id,
        user.email,
      ),
    };
  }

  it('creates, lists, updates and deletes user-private cycle events', async () => {
    const { token } = await tokenFor();
    const created = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(token))
      .send({
        date: '2026-06-02',
        type: 'period',
        flow: 'medium',
      })
      .expect(201);
    const createdBody = created.body as {
      id: string;
      flow: string;
      symptoms: string[];
    };
    expect(createdBody.flow).toBe('medium');
    expect(createdBody.symptoms).toEqual([]);

    const symptoms = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(token))
      .send({
        date: '2026-06-03',
        type: 'symptoms',
        symptoms: [' cramps ', 'cramps', 'headache'],
        predicted: true,
        uncertain: true,
      })
      .expect(201);
    expect((symptoms.body as { symptoms: string[] }).symptoms).toEqual([
      'cramps',
      'headache',
    ]);

    const list = await request(app.getHttpServer())
      .get(`${BASE}?from=2026-06-01&to=2026-06-30`)
      .set(AUTH, bearer(token))
      .expect(200);
    const listBody = list.body as {
      items: Array<{ id: string; date: string; type: string }>;
      total: number;
    };
    expect(listBody.total).toBe(2);
    expect(listBody.items.map((item) => item.type)).toEqual([
      'period',
      'symptoms',
    ]);

    const updated = await request(app.getHttpServer())
      .patch(`${BASE}/${createdBody.id}`)
      .set(AUTH, bearer(token))
      .send({ flow: 'heavy', predicted: true })
      .expect(200);
    expect(updated.body).toMatchObject({ flow: 'heavy', predicted: true });

    await request(app.getHttpServer())
      .delete(`${BASE}/${createdBody.id}`)
      .set(AUTH, bearer(token))
      .expect(204);
    await request(app.getHttpServer())
      .get(`${BASE}/${createdBody.id}`)
      .set(AUTH, bearer(token))
      .expect(404);
  });

  it('enforces ownership and validates range/type/payload bounds', async () => {
    const owner = await tokenFor();
    const other = await tokenFor();
    const created = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send({ date: '2026-06-02', type: 'fertile' })
      .expect(201);
    const id = (created.body as { id: string }).id;

    for (const method of ['get', 'patch', 'delete'] as const) {
      await request(app.getHttpServer())
        [method](`${BASE}/${id}`)
        .set(AUTH, bearer(other.token))
        .send(method === 'patch' ? { flow: 'light' } : undefined)
        .expect(404);
    }

    for (const payload of [
      { date: '2026-06-02', type: 'unknown' },
      { date: '2026-06-02', type: 'period', flow: 'storm' },
      { date: '2026-06-02', type: 'symptoms', symptoms: ['x'.repeat(41)] },
    ]) {
      await request(app.getHttpServer())
        .post(BASE)
        .set(AUTH, bearer(owner.token))
        .send(payload)
        .expect(400);
    }
    await request(app.getHttpServer())
      .get(`${BASE}?from=2026-06-30&to=2026-06-01`)
      .set(AUTH, bearer(owner.token))
      .expect(400);
    await request(app.getHttpServer())
      .get(`${BASE}?from=2025-01-01&to=2026-06-30`)
      .set(AUTH, bearer(owner.token))
      .expect(400);
    await request(app.getHttpServer())
      .get(`${BASE}?from=2026-06-01&to=2026-06-30&limit=201`)
      .set(AUTH, bearer(owner.token))
      .expect(400);
  });
});
