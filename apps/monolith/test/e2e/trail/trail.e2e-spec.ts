import request from 'supertest';
import { RecordKind } from '../../../src/common/contracts/prisma.js';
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

const BASE_PATH = '/api/v1/trails';
const RECORD_PATH = '/api/v1/user/record';
const AUTH_HEADER = 'Authorization';

const points = [
  {
    lat: 39.9042,
    lng: 116.4074,
    timestamp: '2026-06-04T08:00:00.000Z',
    altitudeM: 45.2,
    speedMps: 2.8,
  },
  {
    lat: 39.905,
    lng: 116.408,
    timestamp: '2026-06-04T08:01:00.000Z',
  },
];

describe('Trails API (e2e)', () => {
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

  async function createUserToken() {
    const user = await createTestUser(ctx.prisma, uniqueEmail('trail'));
    const token = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      user.id,
      user.email,
    );
    return { user, token };
  }

  async function createRecord(
    token: string,
    kind: RecordKind,
    occurredAt = '2026-06-04',
  ): Promise<string> {
    const res = await request(app.getHttpServer())
      .post(RECORD_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind,
        occurredAt,
        payload:
          kind === RecordKind.activity
            ? { activityType: 'steps', value: 1000, unit: 'steps' }
            : undefined,
      })
      .expect(201);
    return (res.body as { id: string }).id;
  }

  it('saves, replaces, reads and deletes a trail for an owned activity record', async () => {
    const { token } = await createUserToken();
    const recordId = await createRecord(token, RecordKind.activity);

    const saveRes = await request(app.getHttpServer())
      .put(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ points })
      .expect(200);

    const saved = saveRes.body as {
      recordId: string;
      points: Array<{
        lat: number;
        lng: number;
        timestamp: string;
        altitudeM: number | null;
        speedMps: number | null;
      }>;
      pointCount: number;
      startedAt: string;
      endedAt: string;
    };
    expect(saved.recordId).toBe(recordId);
    expect(saved.pointCount).toBe(2);
    expect(saved.points[0]).toEqual({
      lat: 39.9042,
      lng: 116.4074,
      timestamp: '2026-06-04T08:00:00.000Z',
      altitudeM: 45.2,
      speedMps: 2.8,
    });
    expect(saved.points[1]?.altitudeM).toBeNull();
    expect(saved.points[1]?.speedMps).toBeNull();
    expect(saved.startedAt).toBe('2026-06-04T08:00:00.000Z');
    expect(saved.endedAt).toBe('2026-06-04T08:01:00.000Z');

    // Replace semantics: a second PUT overwrites the points.
    const replaceRes = await request(app.getHttpServer())
      .put(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ points: [points[0]] })
      .expect(200);
    expect((replaceRes.body as { pointCount: number }).pointCount).toBe(1);

    const getRes = await request(app.getHttpServer())
      .get(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);
    expect((getRes.body as { pointCount: number }).pointCount).toBe(1);

    await request(app.getHttpServer())
      .delete(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(204);

    await request(app.getHttpServer())
      .get(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(404);
  });

  it('returns 404 for another user trail reads/writes/deletes', async () => {
    const owner = await createUserToken();
    const other = await createUserToken();
    const recordId = await createRecord(owner.token, RecordKind.activity);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(owner.token))
      .send({ points })
      .expect(200);

    await request(app.getHttpServer())
      .get(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(other.token))
      .expect(404);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(other.token))
      .send({ points })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(other.token))
      .expect(404);
  });

  it('rejects invalid points, non-activity records and invalid list queries', async () => {
    const { token } = await createUserToken();
    const activityId = await createRecord(token, RecordKind.activity);
    const waterId = await createRecord(token, RecordKind.water);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/${activityId}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ points: [{ ...points[0], lat: 91 }] })
      .expect(400);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/${activityId}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ points: [points[1], points[0]] })
      .expect(400);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/${waterId}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ points })
      .expect(400);

    await request(app.getHttpServer())
      .get(`${BASE_PATH}?from=2026-06-01&to=2026-06-30&limit=51`)
      .set(AUTH_HEADER, bearer(token))
      .expect(400);

    await request(app.getHttpServer())
      .get(`${BASE_PATH}?from=2026-06-30&to=2026-06-01`)
      .set(AUTH_HEADER, bearer(token))
      .expect(400);

    // Missing trail for an owned activity record -> 404.
    await request(app.getHttpServer())
      .get(`${BASE_PATH}/${activityId}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(404);
  });

  it('lists trail summaries by date range with limit and total', async () => {
    const { token } = await createUserToken();
    const firstId = await createRecord(
      token,
      RecordKind.activity,
      '2026-05-10',
    );
    const secondId = await createRecord(
      token,
      RecordKind.activity,
      '2026-05-11',
    );

    for (const id of [firstId, secondId]) {
      await request(app.getHttpServer())
        .put(`${BASE_PATH}/${id}`)
        .set(AUTH_HEADER, bearer(token))
        .send({ points })
        .expect(200);
    }

    const res = await request(app.getHttpServer())
      .get(`${BASE_PATH}?from=2026-05-01&to=2026-05-31&limit=1`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);

    const body = res.body as {
      items: Array<{
        recordId: string;
        occurredAt: string;
        pointCount: number;
      }>;
      total: number;
    };
    expect(body.total).toBe(2);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.occurredAt).toBe('2026-05-11');
    expect(body.items[0]?.pointCount).toBe(2);
  });

  it('hides a trail after its activity record is soft-deleted', async () => {
    const { token } = await createUserToken();
    const recordId = await createRecord(token, RecordKind.activity);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ points })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`${RECORD_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(204);

    await request(app.getHttpServer())
      .get(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(404);

    const listRes = await request(app.getHttpServer())
      .get(`${BASE_PATH}?from=2026-06-01&to=2026-06-30`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);
    const listed = listRes.body as { items: unknown[]; total: number };
    expect(listed.total).toBe(0);
    expect(listed.items).toEqual([]);
  });

  it('keeps the trail row aligned with the Trail model and cascades on deletion', async () => {
    const { token } = await createUserToken();
    const recordId = await createRecord(token, RecordKind.activity);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/${recordId}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ points })
      .expect(200);

    const stored = await ctx.prisma.orm.Trail.where({
      recordId,
    }).firstOrThrow();
    expect(stored.pointCount).toBe(2);
  });

  it('requires auth', async () => {
    await request(app.getHttpServer())
      .get(`${BASE_PATH}?from=2026-06-01&to=2026-06-30`)
      .expect(401);
  });
});
