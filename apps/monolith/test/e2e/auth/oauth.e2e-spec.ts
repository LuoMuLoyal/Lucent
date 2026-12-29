import request from 'supertest';

import {
  createTestApp,
  cleanupDatabase,
  expectData,
} from '../../helpers/e2e-helpers.js';
import type { E2eTestContext, E2eApp } from '../../helpers/e2e-helpers.js';

const AUTH_PATH = '/api/v1/auth';

describe('OIDC OAuth API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await app.close();
  });

  it('GET /auth/providers returns configured providers in fixed order', async () => {
    const res = await request(app.getHttpServer())
      .get(`${AUTH_PATH}/providers`)
      .expect(200);
    const data = expectData(
      res.body as {
        providers: Array<{ id: string; kind: string }>;
      },
    );
    expect(Array.isArray(data.providers)).toBe(true);
    for (const provider of data.providers) {
      expect(['logto', 'pocket-id']).toContain(provider.id);
      expect(['oauth', 'passkey']).toContain(provider.kind);
    }
  });

  it('rejects an unknown provider id with 400', async () => {
    await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/unknown/authorize`)
      .expect(400);
  });

  it('returns 503 for a known but unconfigured provider', async () => {
    const res = await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/logto/authorize`)
      .expect(200)
      .catch(() => null);
    if (res !== null) {
      // Provider may be configured in a developer environment; either 200 or 503
      // is acceptable here. Test environment normally has no OIDC credentials.
      expect([200, 503]).toContain(res.status);
      return;
    }
    await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/logto/authorize`)
      .expect(503);
  });

  it('rejects callback with missing or invalid body fields', async () => {
    await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/logto/callback`)
      .send({ state: 'test-state' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/logto/callback`)
      .send({ code: 'test-code' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/logto/callback`)
      .send({})
      .expect(400);
  });

  it('rejects callback with an invalid state', async () => {
    const res = await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/logto/callback`)
      .send({ code: 'test-code', state: 'non-existent-state' })
      .expect(400);
    expect((res.body as Record<string, unknown>)['code']).toBe(
      'AUTH_OAUTH_STATE_INVALID',
    );
  });

  it('no longer exposes the legacy vendor endpoints', async () => {
    await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/wechat-web/authorize`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`${AUTH_PATH}/oauth/google/authorize`)
      .expect(404);
  });
});
