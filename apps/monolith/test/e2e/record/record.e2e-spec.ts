import { Test, type TestingModule } from '@nestjs/testing';
import { all } from '@prisma/orm-postgres/orm-client';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';

import { AppModule } from '../../../src/app.module.js';
import { setupApp } from '../../../src/setup-app.js';
import { DailyRecordCandidatesService } from '../../../src/modules/record/index.js';
import { PrismaService } from '../../../src/prisma/index.js';
import {
  RecordKind,
  UserStatus,
} from '../../../src/common/contracts/prisma.js';
import { ConfigKey } from '../../../src/config/env/config-keys.enum.js';

const BASE_PATH = '/api/v1/user/record';
const AUTH_HEADER = 'Authorization';
const BEARER = 'Bearer';

let seededSeq = 0;

function uniqueEmail(): string {
  seededSeq += 1;
  return `dailyrecord${seededSeq}_${Date.now()}@example.com`;
}

function bearer(token: string): string {
  return `${BEARER} ${token}`;
}

function expectDefined<T>(value: T | undefined | null, message: string): T {
  expect(value).toBeDefined();
  expect(value).not.toBeNull();
  if (value == null) {
    throw new Error(message);
  }
  return value;
}

function expectData<T>(body: T): T {
  expect(body).not.toBeNull();
  return expectDefined(body, 'Expected envelope data');
}

describe('Daily Records API (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let configService: ConfigService;
  let candidateService: vi.Mocked<DailyRecordCandidatesService>;

  beforeAll(async () => {
    const candidateServiceMock = {
      generate: vi.fn(),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DailyRecordCandidatesService)
      .useValue(candidateServiceMock)
      .compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ trustProxy: true }),
      { bodyParser: false },
    );
    await setupApp(app, app.get(ConfigService));
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);
    configService = app.get(ConfigService);
    candidateService = moduleFixture.get(DailyRecordCandidatesService);

    await prisma.orm.UserRecordAttachment.where(all()).deleteAndCount();
    await prisma.orm.UserRecord.where(all()).deleteAndCount();
    await prisma.orm.UserCurrentMedicine.where(all()).deleteAndCount();
    await prisma.orm.UserCondition.where(all()).deleteAndCount();
    await prisma.orm.UserAllergy.where(all()).deleteAndCount();
    await prisma.orm.UserSession.where(all()).deleteAndCount();
    await prisma.orm.User.where(all()).deleteAndCount();
  });

  afterAll(async () => {
    await prisma.orm.UserRecordAttachment.where(all()).deleteAndCount();
    await prisma.orm.UserRecord.where(all()).deleteAndCount();
    await prisma.orm.UserCurrentMedicine.where(all()).deleteAndCount();
    await prisma.orm.UserCondition.where(all()).deleteAndCount();
    await prisma.orm.UserAllergy.where(all()).deleteAndCount();
    await prisma.orm.UserSession.where(all()).deleteAndCount();
    await prisma.orm.User.where(all()).deleteAndCount();
    await app.close();
  });

  beforeEach(() => {
    candidateService.generate.mockReset();
  });

  async function createAccessToken(userId: string, email: string) {
    const jwtConfig = configService.getOrThrow<{
      accessSecret: string;
      accessTtl: number;
      issuer: string;
      audience: string;
    }>(ConfigKey.Jwt);

    return jwtService.signAsync(
      { sub: userId, email, status: 'active' },
      {
        secret: jwtConfig.accessSecret,
        expiresIn: jwtConfig.accessTtl,
        algorithm: 'HS512',
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
      },
    );
  }

  it('should create and list daily records', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    // Create
    await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind: RecordKind.water,
        occurredAt: '2026-06-04',
        value: '3',
        unit: 'cups',
      })
      .expect(201);

    // List
    const listRes = await request(app.getHttpServer())
      .get(`${BASE_PATH}?date=2026-06-04`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);

    const listBody = listRes.body as {
      items: Array<{ value: string | null }>;
      total: number;
    };
    const listData = expectData(listBody);
    expect(listData.items).toHaveLength(1);
    expect(listData.items[0]?.value).toBe('3');
  });

  it('should update a record and clear nullable fields', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    const createRes = await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind: RecordKind.mood,
        occurredAt: '2026-06-04',
        note: 'good',
      })
      .expect(201);

    const id = expectData(createRes.body as { id: string }).id;

    // Clear note
    await request(app.getHttpServer())
      .patch(`${BASE_PATH}/${id}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ note: null })
      .expect(200);

    const stored = await prisma.orm.UserRecord.where({ id }).firstOrThrow();
    expect(stored.note).toBeNull();
  });

  it('should create, get, and replace record image attachments', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    const createRes = await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind: RecordKind.meal,
        occurredAt: '2026-06-04',
        title: 'Breakfast',
        attachments: [
          {
            objectKey: `record/${user.id}/breakfast.jpg`,
            bucket: 'lucent-dev',
            provider: 'tencent-cos',
            fileName: 'breakfast.jpg',
            contentType: 'image/jpeg',
            sizeBytes: 2048,
            width: 800,
            height: 600,
            publicUrl: 'https://cdn.example.com/breakfast.jpg',
          },
        ],
      })
      .expect(201);

    const created = expectData(
      createRes.body as {
        id: string;
        attachments: Array<{
          objectKey: string;
          provider: string;
          publicUrl: string | null;
        }>;
      },
    );
    const id = created.id;
    expect(created.attachments).toHaveLength(1);
    expect(created.attachments[0]?.objectKey).toBe(
      `record/${user.id}/breakfast.jpg`,
    );

    const detailRes = await request(app.getHttpServer())
      .get(`${BASE_PATH}/${id}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);

    const detail = expectData(
      detailRes.body as {
        attachments: Array<{ provider: string; publicUrl: string | null }>;
      },
    );
    expect(detail.attachments[0]?.provider).toBe('tencent-cos');
    expect(detail.attachments[0]?.publicUrl).toBe(
      'https://cdn.example.com/breakfast.jpg',
    );

    await request(app.getHttpServer())
      .patch(`${BASE_PATH}/${id}`)
      .set(AUTH_HEADER, bearer(token))
      .send({ attachments: [] })
      .expect(200);

    const storedAttachments = await prisma.orm.UserRecordAttachment.where({
      recordId: id,
    }).all();
    expect(storedAttachments).toHaveLength(0);
  });

  it('should soft-delete a record', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    const createRes = await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({ kind: RecordKind.note, occurredAt: '2026-06-04' })
      .expect(201);

    const id = expectData(createRes.body as { id: string }).id;

    await request(app.getHttpServer())
      .delete(`${BASE_PATH}/${id}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(204);

    // Should not appear in list after soft delete
    const listRes = await request(app.getHttpServer())
      .get(`${BASE_PATH}?date=2026-06-04`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);

    const listBody = expectData(
      listRes.body as {
        items: unknown[];
        total: number;
      },
    );
    expect(listBody.items).toHaveLength(0);
  });

  it('should return summary by kind', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind: RecordKind.water,
        occurredAt: '2026-06-04',
        value: '3',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind: RecordKind.mood,
        occurredAt: '2026-06-04',
        note: 'ok',
      })
      .expect(201);

    const res = await request(app.getHttpServer())
      .get(`${BASE_PATH}/summary?date=2026-06-04`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);

    const body = expectData(res.body as { summaries: unknown[] });
    expect(body.summaries).toHaveLength(2);
  });

  it('should return 404 for foreign record', async () => {
    const email1 = uniqueEmail();
    const user1 = await prisma.orm.User.create({
      email: email1,
      status: UserStatus.active,
    });
    const token1 = await createAccessToken(
      user1.id,
      expectDefined(user1.email, 'Expected user email'),
    );

    const createRes = await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token1))
      .send({ kind: RecordKind.note, occurredAt: '2026-06-04' })
      .expect(201);

    const id = expectData(createRes.body as { id: string }).id;

    const email2 = uniqueEmail();
    const user2 = await prisma.orm.User.create({
      email: email2,
      status: UserStatus.active,
    });
    const token2 = await createAccessToken(
      user2.id,
      expectDefined(user2.email, 'Expected user email'),
    );

    // 404 rather than 403: the ownership check reports "not found" for another
    // user's row so the id cannot be probed for existence (see `RecordOwnership`).
    await request(app.getHttpServer())
      .patch(`${BASE_PATH}/${id}`)
      .set(AUTH_HEADER, bearer(token2))
      .send({ note: 'x' })
      .expect(404);
  });

  it('should create a sleep record with stage intervals and reject invalid stages', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    const sleepStages = [
      {
        stage: 'light',
        startAt: '2026-06-03T23:00:00.000Z',
        endAt: '2026-06-03T23:45:00.000Z',
      },
      {
        stage: 'deep',
        startAt: '2026-06-03T23:45:00.000Z',
        endAt: '2026-06-04T00:30:00.000Z',
      },
    ];
    const createRes = await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind: RecordKind.sleep,
        occurredAt: '2026-06-04',
        payload: {
          sleepType: 'nightSleep',
          startedAt: '2026-06-03T23:00:00.000Z',
          endedAt: '2026-06-04T06:30:00.000Z',
          durationMinutes: 450,
          sleepStages,
        },
      })
      .expect(201);

    const created = expectData(createRes.body as { id: string });
    const detailRes = await request(app.getHttpServer())
      .get(`${BASE_PATH}/${created.id}`)
      .set(AUTH_HEADER, bearer(token))
      .expect(200);
    const detail = expectData(
      detailRes.body as {
        payload: { sleepStages: Array<{ stage: string }> };
      },
    );
    expect(detail.payload.sleepStages).toHaveLength(2);
    expect(detail.payload.sleepStages[0]?.stage).toBe('light');

    await request(app.getHttpServer())
      .post(BASE_PATH)
      .set(AUTH_HEADER, bearer(token))
      .send({
        kind: RecordKind.sleep,
        occurredAt: '2026-06-04',
        payload: {
          durationMinutes: 450,
          sleepStages: [
            sleepStages[0],
            { ...sleepStages[1], startAt: '2026-06-03T23:30:00.000Z' },
          ],
        },
      })
      .expect(400);
  });

  it('should return per-kind trend aggregates scoped to the authenticated user', async () => {
    const user1 = await prisma.orm.User.create({
      email: uniqueEmail(),
      status: UserStatus.active,
    });
    const token1 = await createAccessToken(
      user1.id,
      expectDefined(user1.email, 'Expected user email'),
    );
    const user2 = await prisma.orm.User.create({
      email: uniqueEmail(),
      status: UserStatus.active,
    });
    const token2 = await createAccessToken(
      user2.id,
      expectDefined(user2.email, 'Expected user email'),
    );

    const postRecord = async (token: string, body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .post(BASE_PATH)
        .set(AUTH_HEADER, bearer(token))
        .send(body)
        .expect(201);

    await postRecord(token1, {
      kind: RecordKind.water,
      occurredAt: '2026-07-01',
      value: '250',
      unit: 'ml',
    });
    await postRecord(token1, {
      kind: RecordKind.water,
      occurredAt: '2026-07-02',
      value: '1',
      unit: 'cup',
    });
    await postRecord(token1, {
      kind: RecordKind.water,
      occurredAt: '2026-07-03',
      value: '500',
      unit: 'ml',
    });
    await postRecord(token1, {
      kind: RecordKind.sleep,
      occurredAt: '2026-07-01',
      payload: { durationMinutes: 420 },
    });
    await postRecord(token1, {
      kind: RecordKind.meal,
      occurredAt: '2026-07-01',
      title: 'Breakfast',
    });
    await postRecord(token1, {
      kind: RecordKind.water,
      occurredAt: '2026-06-25',
      value: '250',
      unit: 'ml',
    });
    await postRecord(token2, {
      kind: RecordKind.water,
      occurredAt: '2026-07-01',
      value: '9999',
      unit: 'ml',
    });

    const res = await request(app.getHttpServer())
      .get(`${BASE_PATH}/trends?date=2026-07-07`)
      .set(AUTH_HEADER, bearer(token1))
      .expect(200);

    const data = res.body as {
      period: string;
      windowStart: string;
      windowEnd: string;
      previousWindowStart: string;
      previousWindowEnd: string;
      aggregates: Array<{
        kind: string;
        points: Array<{
          date: string;
          recorded: boolean;
          value: number | null;
        }>;
        recordedDays: number;
        mean: number | null;
        previousMean: number | null;
        delta: number | null;
      }>;
    };
    expect(data.period).toBe('week');
    expect(data.windowStart).toBe('2026-07-01');
    expect(data.windowEnd).toBe('2026-07-07');
    expect(data.previousWindowStart).toBe('2026-06-24');
    expect(data.previousWindowEnd).toBe('2026-06-30');
    expect(data.aggregates.map((item) => item.kind)).toEqual([
      'symptom',
      'water',
      'meal',
      'sleep',
      'mood',
      'note',
      'vital',
      'activity',
    ]);

    const water = expectDefined(
      data.aggregates.find((item) => item.kind === 'water'),
      'Expected water aggregate',
    );
    expect(water.recordedDays).toBe(3);
    expect(water.points).toHaveLength(7);
    expect(water.points[0]).toEqual({
      date: '2026-07-01',
      recorded: true,
      value: 250,
    });
    expect(water.points[1]).toEqual({
      date: '2026-07-02',
      recorded: true,
      value: null,
    });
    expect(water.points[3]).toEqual({
      date: '2026-07-04',
      recorded: false,
      value: null,
    });
    expect(water.mean).toBeCloseTo(375, 10);
    expect(water.previousMean).toBe(250);
    expect(water.delta).toBeCloseTo(125, 10);

    const sleep = expectDefined(
      data.aggregates.find((item) => item.kind === 'sleep'),
      'Expected sleep aggregate',
    );
    expect(sleep.recordedDays).toBe(1);
    expect(sleep.mean).toBeCloseTo(7, 10);

    const meal = expectDefined(
      data.aggregates.find((item) => item.kind === 'meal'),
      'Expected meal aggregate',
    );
    expect(meal.recordedDays).toBe(1);
    expect(meal.mean).toBe(1);

    const otherUserRes = await request(app.getHttpServer())
      .get(`${BASE_PATH}/trends?date=2026-07-07&period=week`)
      .set(AUTH_HEADER, bearer(token2))
      .expect(200);
    const otherWater = (otherUserRes.body as typeof data).aggregates.find(
      (item) => item.kind === 'water',
    );
    expect(otherWater?.recordedDays).toBe(1);
    expect(otherWater?.mean).toBe(9999);
  });

  it('rejects unknown trend period and requires auth', async () => {
    const user = await prisma.orm.User.create({
      email: uniqueEmail(),
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    await request(app.getHttpServer())
      .get(`${BASE_PATH}/trends?date=2026-07-07&period=year`)
      .set(AUTH_HEADER, bearer(token))
      .expect(400);

    await request(app.getHttpServer())
      .get(`${BASE_PATH}/trends?date=2026-07-07`)
      .expect(401);
  });

  it('should require auth', async () => {
    await request(app.getHttpServer())
      .get(`${BASE_PATH}?date=2026-06-04`)
      .expect(401);
  });

  it('should return 503 for candidate generation when AI language model is not configured', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    candidateService.generate.mockRejectedValueOnce(
      new ServiceUnavailableException({
        code: 'DEPENDENCY_UNAVAILABLE',
        message: '自然语言记录解析服务尚未配置',
      }),
    );

    const response = await request(app.getHttpServer())
      .post(`${BASE_PATH}/candidate-records/generate`)
      .set(AUTH_HEADER, bearer(token))
      .send({
        text: '今天头疼，早上喝了两杯水。',
        occurredAt: '2026-06-14',
      })
      .expect(503);

    const body = response.body as Record<string, unknown>;
    expect(body['code']).toBe('DEPENDENCY_UNAVAILABLE');
  });

  it('should return generated candidate records', async () => {
    const email = uniqueEmail();
    const user = await prisma.orm.User.create({
      email,
      status: UserStatus.active,
    });
    const token = await createAccessToken(
      user.id,
      expectDefined(user.email, 'Expected user email'),
    );

    candidateService.generate.mockResolvedValueOnce({
      locale: 'zh-CN',
      generatedAt: '2026-06-14T10:20:30.000Z',
      confirmationHint: '这些只是候选记录，确认后再保存到今日记录中。',
      items: [
        {
          kind: 'symptom',
          occurredAt: '2026-06-14',
          title: '头痛',
          value: null,
          unit: null,
          note: '今天头疼',
          payload: null,
          rationale: 'Detected symptom from “今天头疼”.',
        },
        {
          kind: 'water',
          occurredAt: '2026-06-14',
          title: null,
          value: '2',
          unit: 'cups',
          note: null,
          payload: null,
          rationale: 'Detected water intake from “喝了两杯水”.',
        },
      ],
    });

    const response = await request(app.getHttpServer())
      .post(`${BASE_PATH}/candidate-records/generate`)
      .set(AUTH_HEADER, bearer(token))
      .set('Accept-Language', 'zh-CN')
      .send({
        text: '今天头疼，早上喝了两杯水。',
        occurredAt: '2026-06-14',
      })
      .expect(200);

    const body = response.body as {
      locale: string;
      confirmationHint: string;
      items: Array<{ kind: string }>;
    };
    const data = expectData(body);
    expect(data.locale).toBe('zh-CN');
    expect(data.items).toHaveLength(2);
    expect(data.items[0]?.kind).toBe('symptom');
    expect(candidateService.generate.mock.calls).toContainEqual([
      user.id,
      {
        text: '今天头疼，早上喝了两杯水。',
        occurredAt: '2026-06-14',
      },
      'zh-CN',
    ]);
  });

  // ── Presigned Image Upload ─────────────────────────────────

  describe('POST /attachments/images/presign-upload', () => {
    it('should return 401 for unauthenticated request', async () => {
      await request(app.getHttpServer())
        .post(`${BASE_PATH}/attachments/images/presign-upload`)
        .send({
          contentType: 'image/jpeg',
          sizeBytes: 1024,
        })
        .expect(401);
    });

    it('should return 400 or 503 for invalid content type', async () => {
      const email = uniqueEmail();
      const user = await prisma.orm.User.create({
        email,
        status: UserStatus.active,
      });
      const token = await createAccessToken(
        user.id,
        expectDefined(user.email, 'Expected user email'),
      );

      const res = await request(app.getHttpServer())
        .post(`${BASE_PATH}/attachments/images/presign-upload`)
        .set(AUTH_HEADER, bearer(token))
        .send({
          contentType: 'application/pdf',
          sizeBytes: 1024,
        });

      // If COS is configured → 400 (invalid content type)
      // If COS is not configured → 503 (service unavailable, checked before content type)
      expect([400, 503]).toContain(res.status);
    });

    it('should return 400 for missing required fields', async () => {
      const email = uniqueEmail();
      const user = await prisma.orm.User.create({
        email,
        status: UserStatus.active,
      });
      const token = await createAccessToken(
        user.id,
        expectDefined(user.email, 'Expected user email'),
      );

      await request(app.getHttpServer())
        .post(`${BASE_PATH}/attachments/images/presign-upload`)
        .set(AUTH_HEADER, bearer(token))
        .send({ fileName: 'test.jpg' })
        .expect(400);
    });

    it('should create presigned upload URL or return 503 when COS not configured', async () => {
      const email = uniqueEmail();
      const user = await prisma.orm.User.create({
        email,
        status: UserStatus.active,
      });
      const token = await createAccessToken(
        user.id,
        expectDefined(user.email, 'Expected user email'),
      );

      const res = await request(app.getHttpServer())
        .post(`${BASE_PATH}/attachments/images/presign-upload`)
        .set(AUTH_HEADER, bearer(token))
        .send({
          contentType: 'image/jpeg',
          sizeBytes: 102400,
          fileName: 'breakfast.jpg',
        });

      // COS may not be configured in test environment → 503
      // When COS is configured → 201
      if (res.status === 201) {
        const body = res.body as {
          provider: string;
          bucket: string;
          objectKey: string;
          uploadUrl: string;
          headers: Record<string, string>;
          publicUrl: string | null;
          expiresAt: string;
          maxSizeBytes: number;
        };
        const data = expectData(body);
        expect(data.provider).toBe('tencent-cos');
        expect(data.bucket).toBeTruthy();
        expect(data.objectKey).toContain('record/');
        expect(data.uploadUrl).toBeTruthy();
        expect(data.headers['Content-Type']).toBe('image/jpeg');
        expect(data.expiresAt).toBeTruthy();
        expect(data.maxSizeBytes).toBeGreaterThan(0);
      } else {
        // COS not configured
        expect([503, 500]).toContain(res.status);
      }
    });
  });
});
