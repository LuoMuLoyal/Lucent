import request from 'supertest';
import { DoseLogStatus, MedicineSource } from '#generated/prisma/client.js';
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

const BASE = '/api/v1/meds';
const AUTH = 'Authorization';

describe('Meds API (e2e)', () => {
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

  async function owner() {
    const user = await createTestUser(ctx.prisma, uniqueEmail('meds'));
    const token = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      user.id,
      user.email,
    );
    const med = await ctx.prisma.userCurrentMedicine.create({
      data: {
        userId: user.id,
        source: MedicineSource.manual,
        displayName: '氨氯地平',
        strengthText: '5 mg',
        isCurrent: true,
      },
    });
    return { user, token, med };
  }

  it('reads current stock as null without rows, saves and clears stock', async () => {
    const { token, med } = await owner();

    const empty = await request(app.getHttpServer())
      .get(`${BASE}/stock`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect(empty.body).toEqual({
      items: [
        {
          medId: med.id,
          name: '氨氯地平',
          strength: '5 mg',
          stock: null,
          total: null,
          refillAt: null,
          updatedAt: null,
        },
      ],
    });

    const saved = await request(app.getHttpServer())
      .put(`${BASE}/stock/${med.id}`)
      .set(AUTH, bearer(token))
      .send({ stock: 12, total: 30, refillAt: '2026-07-01' })
      .expect(200);
    expect(saved.body).toMatchObject({
      medId: med.id,
      stock: 12,
      total: 30,
      refillAt: '2026-07-01',
    });

    const listed = await request(app.getHttpServer())
      .get(`${BASE}/stock`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect(
      (listed.body as { items: Array<{ stock: number }> }).items[0]?.stock,
    ).toBe(12);

    await request(app.getHttpServer())
      .put(`${BASE}/stock/${med.id}`)
      .set(AUTH, bearer(token))
      .send({ stock: 40, total: 30 })
      .expect(400);
    await request(app.getHttpServer())
      .delete(`${BASE}/stock/${med.id}`)
      .set(AUTH, bearer(token))
      .expect(204);
    const cleared = await request(app.getHttpServer())
      .get(`${BASE}/stock`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect(
      (cleared.body as { items: Array<{ stock: number | null }> }).items[0]
        ?.stock,
    ).toBeNull();
  });

  it('returns empty taper, saves dated phases, lists monthly dose history', async () => {
    const { user, token, med } = await owner();

    const empty = await request(app.getHttpServer())
      .get(`${BASE}/taper/${med.id}`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect(empty.body).toEqual({ medId: med.id, startDate: null, phases: [] });

    const saved = await request(app.getHttpServer())
      .put(`${BASE}/taper/${med.id}`)
      .set(AUTH, bearer(token))
      .send({
        startDate: '2026-06-01',
        phases: [
          { dose: 10, unit: 'mg', days: 7 },
          { dose: 5, unit: 'mg', days: null },
        ],
      })
      .expect(200);
    expect(saved.body).toEqual({
      medId: med.id,
      startDate: '2026-06-01',
      phases: [
        {
          dose: 10,
          unit: 'mg',
          days: 7,
          startDate: '2026-06-01',
          endDate: '2026-06-07',
        },
        {
          dose: 5,
          unit: 'mg',
          days: null,
          startDate: '2026-06-08',
          endDate: null,
        },
      ],
    });

    await request(app.getHttpServer())
      .put(`${BASE}/taper/${med.id}`)
      .set(AUTH, bearer(token))
      .send({
        startDate: '2026-06-01',
        phases: [{ dose: 10, unit: 'mg', days: 0 }],
      })
      .expect(400);

    await ctx.prisma.userDoseLog.createMany({
      data: [
        {
          userId: user.id,
          currentMedicineId: med.id,
          status: DoseLogStatus.taken,
          scheduledFor: new Date('2026-06-01'),
        },
        {
          userId: user.id,
          currentMedicineId: med.id,
          status: DoseLogStatus.skipped,
          scheduledFor: new Date('2026-06-01'),
        },
        {
          userId: user.id,
          currentMedicineId: med.id,
          status: DoseLogStatus.missed,
          scheduledFor: new Date('2026-06-02'),
        },
        {
          userId: user.id,
          currentMedicineId: med.id,
          status: DoseLogStatus.planned,
          scheduledFor: new Date('2026-06-03'),
        },
      ],
    });
    const history = await request(app.getHttpServer())
      .get(`${BASE}/history?month=2026-06`)
      .set(AUTH, bearer(token))
      .expect(200);
    expect(history.body).toMatchObject({
      month: '2026-06',
      totals: { taken: 1, skipped: 1, missed: 1, planned: 1 },
    });
    const body = history.body as { days: unknown[]; adherence: number };
    expect(body.days).toHaveLength(3);
    expect(body.adherence).toBeCloseTo(1 / 3);

    await request(app.getHttpServer())
      .get(`${BASE}/history?month=2026-13`)
      .set(AUTH, bearer(token))
      .expect(400);
  });

  it('returns 404 for foreign medicine ids', async () => {
    const ownerA = await owner();
    const ownerB = await owner();
    const auth = bearer(ownerB.token);
    await request(app.getHttpServer())
      .put(`${BASE}/stock/${ownerA.med.id}`)
      .set(AUTH, auth)
      .send({ stock: 1 })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`${BASE}/stock/${ownerA.med.id}`)
      .set(AUTH, auth)
      .expect(404);
    await request(app.getHttpServer())
      .get(`${BASE}/taper/${ownerA.med.id}`)
      .set(AUTH, auth)
      .expect(404);
    await request(app.getHttpServer())
      .put(`${BASE}/taper/${ownerA.med.id}`)
      .set(AUTH, auth)
      .send({ startDate: '2026-06-01', phases: [{ dose: 5, unit: 'mg' }] })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`${BASE}/taper/${ownerA.med.id}`)
      .set(AUTH, auth)
      .expect(404);
  });
});
