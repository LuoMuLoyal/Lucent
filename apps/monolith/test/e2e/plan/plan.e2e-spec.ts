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

const BASE = '/api/v1/plans';
const AUTH = 'Authorization';

describe('Plans API (e2e)', () => {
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
    const user = await createTestUser(ctx.prisma, uniqueEmail('plan'));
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

  const body = {
    title: '减脂 30 天',
    goal: 'lose',
    subtitle: '高蛋白',
    calories: 1800,
    days: 30,
    mealsPerDay: 3,
    proteinG: 130,
    carbsG: 180,
    fatG: 50,
    tags: ['clean', 'high-protein'],
    difficulty: 'medium',
    active: true,
    day: 1,
  };

  it('creates, switches active plan, updates and deletes', async () => {
    const { token } = await tokenFor();
    const first = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(token))
      .send(body)
      .expect(201);
    expect(first.body).toMatchObject({
      title: body.title,
      active: true,
      tags: body.tags,
      day: 1,
    });
    const firstId = (first.body as { id: string }).id;

    const second = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(token))
      .send({ ...body, title: '第二套', active: true })
      .expect(201);
    const secondId = (second.body as { id: string }).id;

    const activeList = await request(app.getHttpServer())
      .get(`${BASE}?active=true`)
      .set(AUTH, bearer(token))
      .expect(200);
    const activeBody = activeList.body as {
      items: Array<{ id: string; title: string }>;
      total: number;
    };
    expect(activeBody.total).toBe(1);
    expect(activeBody.items[0]?.id).toBe(secondId);

    const firstAfter = await request(app.getHttpServer())
      .get(`${BASE}/${firstId}`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect((firstAfter.body as { active: boolean }).active).toBe(false);

    const updated = await request(app.getHttpServer())
      .patch(`${BASE}/${secondId}`)
      .set(AUTH, bearer(token))
      .send({ day: 12, subtitle: null })
      .expect(200);
    expect((updated.body as { day: number }).day).toBe(12);
    expect((updated.body as { subtitle: string | null }).subtitle).toBeNull();

    await request(app.getHttpServer())
      .delete(`${BASE}/${secondId}`)
      .set(AUTH, bearer(token))
      .expect(204);
    await request(app.getHttpServer())
      .get(`${BASE}/${secondId}`)
      .set(AUTH, bearer(token))
      .expect(404);
  });

  it('hides plans from other users and validates ranges/day/limits', async () => {
    const owner = await tokenFor();
    const other = await tokenFor();
    const created = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send(body)
      .expect(201);
    const id = (created.body as { id: string }).id;

    for (const method of ['get', 'patch', 'delete'] as const) {
      await request(app.getHttpServer())
        [method](`${BASE}/${id}`)
        .set(AUTH, bearer(other.token))
        .send(method === 'patch' ? { title: 'hijack' } : undefined)
        .expect(404);
    }

    await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send({ ...body, day: 31 })
      .expect(400);
    await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send({ ...body, calories: 0 })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`${BASE}/${id}`)
      .set(AUTH, bearer(owner.token))
      .send({ days: 5, day: 6 })
      .expect(400);
    await request(app.getHttpServer())
      .get(`${BASE}?limit=51`)
      .set(AUTH, bearer(owner.token))
      .expect(400);
    await request(app.getHttpServer())
      .patch(`${BASE}/${id}`)
      .set(AUTH, bearer(owner.token))
      .send({})
      .expect(400);
  });
});
