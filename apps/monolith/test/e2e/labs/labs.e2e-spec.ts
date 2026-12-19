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

const BASE = '/api/v1/labs';
const AUTH = 'Authorization';

describe('Labs API (e2e)', () => {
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
    const user = await createTestUser(ctx.prisma, uniqueEmail('lab'));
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

  it('creates a report with results, replaces results, lists and computes trends', async () => {
    const { token } = await tokenFor();
    const first = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(token))
      .send({
        title: '血常规',
        type: 'blood',
        lab: '市医院',
        occurredAt: '2026-06-01',
        results: [
          { name: 'Hb', value: 130, unit: 'g/L', low: 120, high: 160 },
          { name: 'Note', text: 'negative' },
        ],
      })
      .expect(201);
    const firstBody = first.body as {
      id: string;
      occurredAt: string;
      results: Array<{ name: string; flag: string; position: number }>;
    };
    expect(firstBody.occurredAt).toBe('2026-06-01');
    expect(firstBody.results[0]).toMatchObject({
      name: 'Hb',
      flag: 'normal',
      position: 0,
    });
    expect(firstBody.results[1]).toMatchObject({
      name: 'Note',
      flag: 'unknown',
      position: 1,
    });

    const second = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(token))
      .send({
        title: '复查',
        occurredAt: '2026-06-10',
        results: [{ name: 'Hb', value: 110, unit: 'g/L', low: 120, high: 160 }],
      })
      .expect(201);
    const secondBody = second.body as { id: string };

    const replaced = await request(app.getHttpServer())
      .patch(`${BASE}/${secondBody.id}`)
      .set(AUTH, bearer(token))
      .send({
        note: '空腹',
        results: [{ name: 'Hb', value: 143, low: 120, high: 160 }],
      })
      .expect(200);
    const replacedBody = replaced.body as {
      note: string;
      results: Array<{ value: number; flag: string }>;
    };
    expect(replacedBody.note).toBe('空腹');
    expect(replacedBody.results).toHaveLength(1);
    expect(replacedBody.results[0]).toMatchObject({
      value: 143,
      flag: 'normal',
    });

    const list = await request(app.getHttpServer())
      .get(`${BASE}?from=2026-06-01&to=2026-06-30`)
      .set(AUTH, bearer(token))
      .expect(200);
    const listBody = list.body as {
      items: Array<{ id: string; resultCount: number }>;
      total: number;
    };
    expect(listBody.total).toBe(2);
    expect(listBody.items[0]?.id).toBe(secondBody.id);
    expect(listBody.items[0]?.resultCount).toBe(1);

    const trends = await request(app.getHttpServer())
      .get(`${BASE}/trends?from=2026-06-01&to=2026-06-30`)
      .set(AUTH, bearer(token))
      .expect(200);
    const trendBody = trends.body as {
      series: Array<{
        name: string;
        points: Array<{
          value: number;
          delta: number | null;
          deltaPct: number | null;
        }>;
      }>;
      total: number;
    };
    expect(trendBody.total).toBe(1);
    expect(trendBody.series[0]?.name).toBe('Hb');
    expect(trendBody.series[0]?.points[1]).toMatchObject({
      value: 143,
      delta: 13,
      deltaPct: 10,
    });

    await request(app.getHttpServer())
      .delete(`${BASE}/${firstBody.id}`)
      .set(AUTH, bearer(token))
      .expect(204);
    await request(app.getHttpServer())
      .get(`${BASE}/${firstBody.id}`)
      .set(AUTH, bearer(token))
      .expect(404);
  });

  it('enforces ownership and validates result/range payloads', async () => {
    const owner = await tokenFor();
    const other = await tokenFor();
    const created = await request(app.getHttpServer())
      .post(BASE)
      .set(AUTH, bearer(owner.token))
      .send({ title: '化验', occurredAt: '2026-06-02' })
      .expect(201);
    const id = (created.body as { id: string }).id;

    for (const method of ['get', 'patch', 'delete'] as const) {
      await request(app.getHttpServer())
        [method](`${BASE}/${id}`)
        .set(AUTH, bearer(other.token))
        .send(method === 'patch' ? { title: 'hijack' } : undefined)
        .expect(404);
    }

    for (const payload of [
      { title: 'x', occurredAt: '2026-06-02', results: [{ name: 'A' }] },
      {
        title: 'x',
        occurredAt: '2026-06-02',
        results: [{ name: 'A', low: 1 }],
      },
      {
        title: 'x',
        occurredAt: '2026-06-02',
        results: [{ name: 'A', low: 5, high: 1 }],
      },
      {
        title: 'x',
        occurredAt: '2026-06-02',
        results: [{ name: 'A', value: 1, flag: 'bad' }],
      },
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
      .get(`${BASE}?limit=51`)
      .set(AUTH, bearer(owner.token))
      .expect(400);
  });
});
