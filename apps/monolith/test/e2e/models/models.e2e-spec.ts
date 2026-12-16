import request from 'supertest';
import {
  bearer,
  cleanupDatabase,
  createAccessToken,
  createTestApp,
  createTestUser,
} from '../../helpers/e2e-helpers.js';
import type { E2eApp, E2eTestContext } from '../../helpers/e2e-helpers.js';

const BASE = '/api/v1/user/models';

describe('User Models API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;
  let userId: string;
  let userEmail: string;
  let otherUserId: string;
  let otherUserEmail: string;

  beforeAll(async () => {
    process.env['ASSISTANT_MODEL_ENCRYPTION_KEY'] = Buffer.alloc(
      32,
      7,
    ).toString('base64');
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);
    const user = await createTestUser(ctx.prisma, undefined, 'ModelsUser');
    userId = user.id;
    userEmail = user.email;
    const other = await createTestUser(
      ctx.prisma,
      undefined,
      'OtherModelsUser',
    );
    otherUserId = other.id;
    otherUserEmail = other.email;
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await app.close();
  });

  async function tokenFor(id: string, email: string): Promise<string> {
    return createAccessToken(ctx.jwtService, ctx.configService, id, email);
  }

  it('requires authentication and rejects oversized pages', async () => {
    await request(app.getHttpServer()).get(`${BASE}/providers`).expect(401);
    await request(app.getHttpServer()).get(`${BASE}/catalog`).expect(401);
    const token = await tokenFor(userId, userEmail);
    await request(app.getHttpServer())
      .get(`${BASE}/providers?limit=101`)
      .set('Authorization', bearer(token))
      .expect(400);
    await request(app.getHttpServer())
      .get(`${BASE}/configured?limit=101`)
      .set('Authorization', bearer(token))
      .expect(400);
  });

  it('lists and searches the built-in catalog', async () => {
    const token = await tokenFor(userId, userEmail);
    const list = await request(app.getHttpServer())
      .get(`${BASE}/catalog?limit=5`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(list.body.items).toHaveLength(5);
    expect(list.body.nextCursor).toEqual(expect.any(String));
    const search = await request(app.getHttpServer())
      .get(`${BASE}/catalog?q=anthropic`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(
      (search.body.items as { key: string }[]).map((item) => item.key),
    ).toContain('anthropic');
    const detail = await request(app.getHttpServer())
      .get(`${BASE}/catalog/openai`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(detail.body.authMethods).toEqual(
      expect.arrayContaining(['api_key', 'oauth']),
    );
    expect(detail.body.models.length).toBeGreaterThan(0);
    await request(app.getHttpServer())
      .get(`${BASE}/catalog/does-not-exist`)
      .set('Authorization', bearer(token))
      .expect(404);
  });

  it('creates a custom provider with a sealed API key, hides secrets, and enforces ownership', async () => {
    const token = await tokenFor(userId, userEmail);
    const created = await request(app.getHttpServer())
      .post(`${BASE}/providers`)
      .set('Authorization', bearer(token))
      .send({
        displayName: 'My gateway',
        protocol: 'openai-completions',
        baseUrl: 'https://gateway.example/v1/',
        models: [
          {
            wireModelId: 'deepseek-chat',
            displayName: 'DeepSeek Chat',
            capabilities: {
              input: ['text', 'image'],
              toolUse: true,
              structuredOutput: 'tools',
            },
            thinking: {
              supported: true,
              defaultEffort: 'high',
              levels: [
                { effort: 'low', wire: 'low' },
                { effort: 'high', wire: 'high' },
              ],
            },
          },
        ],
        connection: {
          authMethod: 'api_key',
          credential: { apiKey: 'sk-secret-test-value' },
        },
      })
      .expect(201);
    expect(created.body.baseUrl).toBe('https://gateway.example/v1');
    expect(JSON.stringify(created.body)).not.toContain('sk-secret-test-value');
    expect(JSON.stringify(created.body)).not.toContain('cipher');
    const connections = created.body.connections as {
      id: string;
      hasCredential: boolean;
      status: string;
    }[];
    expect(connections).toHaveLength(1);
    expect(connections[0]?.hasCredential).toBe(true);
    expect(connections[0]?.status).toBe('active');
    const providerId = created.body.id as string;
    const connectionId = connections[0]?.id as string;

    const stored = await ctx.prisma.assistantModelCredential.findUnique({
      where: { connectionId },
    });
    expect(stored).not.toBeNull();
    expect(Buffer.from(stored?.cipher ?? []).toString('utf8')).not.toContain(
      'sk-secret-test-value',
    );

    const list = await request(app.getHttpServer())
      .get(`${BASE}/configured`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(list.body.items).toHaveLength(1);

    const stranger = await tokenFor(otherUserId, otherUserEmail);
    await request(app.getHttpServer())
      .get(`${BASE}/providers/${providerId}`)
      .set('Authorization', bearer(stranger))
      .expect(404);
    await request(app.getHttpServer())
      .patch(`${BASE}/providers/${providerId}`)
      .set('Authorization', bearer(stranger))
      .send({ displayName: 'Stolen' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`${BASE}/providers/${providerId}`)
      .set('Authorization', bearer(stranger))
      .expect(404);
    await request(app.getHttpServer())
      .patch(`${BASE}/connections/${connectionId}`)
      .set('Authorization', bearer(stranger))
      .send({ displayName: 'Stolen' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`${BASE}/connections/${connectionId}`)
      .set('Authorization', bearer(stranger))
      .expect(404);
  });

  it('rejects invalid schema and unsupported reasoning effort', async () => {
    const token = await tokenFor(userId, userEmail);
    await request(app.getHttpServer())
      .post(`${BASE}/providers`)
      .set('Authorization', bearer(token))
      .send({
        displayName: 'x',
        protocol: 'nope',
        baseUrl: 'https://e.example',
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${BASE}/providers`)
      .set('Authorization', bearer(token))
      .send({
        displayName: 'x',
        protocol: 'openai-completions',
        baseUrl: 'https://e.example',
        extra: true,
      })
      .expect(400);
    const models = await request(app.getHttpServer())
      .get(`${BASE}/configured`)
      .set('Authorization', bearer(token))
      .expect(200);
    const modelId = (models.body.items as { id: string }[])[0]?.id as string;
    await request(app.getHttpServer())
      .put(`${BASE}/selection`)
      .set('Authorization', bearer(token))
      .send({ modelId, reasoningEffort: 'medium' })
      .expect(400);
    const stranger = await tokenFor(otherUserId, otherUserEmail);
    await request(app.getHttpServer())
      .put(`${BASE}/selection`)
      .set('Authorization', bearer(stranger))
      .send({ modelId, reasoningEffort: null })
      .expect(400);
  });

  it('blocks deleting a selected model, allows reselecting default, and blocks deleting a non-empty provider', async () => {
    const token = await tokenFor(userId, userEmail);
    const configured = await request(app.getHttpServer())
      .get(`${BASE}/configured`)
      .set('Authorization', bearer(token))
      .expect(200);
    const items = configured.body.items as {
      id: string;
      providerId: string;
    }[];
    const target = items[0];
    expect(target).toBeDefined();
    if (target == null) return;

    const selected = await request(app.getHttpServer())
      .put(`${BASE}/selection`)
      .set('Authorization', bearer(token))
      .send({ modelId: target.id, reasoningEffort: 'low' })
      .expect(200);
    expect(selected.body).toMatchObject({
      modelId: target.id,
      reasoningEffort: 'low',
    });
    await request(app.getHttpServer())
      .get(`${BASE}/selection`)
      .set('Authorization', bearer(token))
      .expect(200);

    await request(app.getHttpServer())
      .delete(`${BASE}/configured/${target.id}`)
      .set('Authorization', bearer(token))
      .expect(409);
    await request(app.getHttpServer())
      .delete(`${BASE}/providers/${target.providerId}`)
      .set('Authorization', bearer(token))
      .expect(409);

    // Updating thinking to drop the selected effort resets the selection to default.
    await request(app.getHttpServer())
      .patch(`${BASE}/configured/${target.id}`)
      .set('Authorization', bearer(token))
      .send({
        thinking: { supported: false, defaultEffort: null, levels: [] },
      })
      .expect(200);
    const afterPatch = await request(app.getHttpServer())
      .get(`${BASE}/selection`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(afterPatch.body).toMatchObject({
      modelId: target.id,
      reasoningEffort: null,
    });

    await request(app.getHttpServer())
      .put(`${BASE}/selection`)
      .set('Authorization', bearer(token))
      .send({ modelId: null, reasoningEffort: null })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`${BASE}/configured/${target.id}`)
      .set('Authorization', bearer(token))
      .expect(200);
    // The provider still has its connection; delete the connection first.
    const provider = await request(app.getHttpServer())
      .get(`${BASE}/providers/${target.providerId}`)
      .set('Authorization', bearer(token))
      .expect(200);
    const connectionId = (provider.body.connections as { id: string }[])[0]
      ?.id as string;
    await request(app.getHttpServer())
      .delete(`${BASE}/connections/${connectionId}`)
      .set('Authorization', bearer(token))
      .expect(200);
    await request(app.getHttpServer())
      .delete(`${BASE}/providers/${target.providerId}`)
      .set('Authorization', bearer(token))
      .expect(200);
  });

  it('returns reserved OAuth unavailable info and cross-user 404', async () => {
    const token = await tokenFor(userId, userEmail);
    const created = await request(app.getHttpServer())
      .post(`${BASE}/providers`)
      .set('Authorization', bearer(token))
      .send({
        displayName: 'OAuth provider',
        protocol: 'openai-completions',
        baseUrl: 'https://oauth.example/v1',
        connection: { authMethod: 'oauth' },
      })
      .expect(201);
    const connectionId = (created.body.connections as { id: string }[])[0]
      ?.id as string;
    const started = await request(app.getHttpServer())
      .post(`${BASE}/connections/${connectionId}/oauth/start`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(started.body).toEqual({
      available: false,
      reason: 'oauth_not_supported',
      connectionId,
    });
    const stranger = await tokenFor(otherUserId, otherUserEmail);
    await request(app.getHttpServer())
      .post(`${BASE}/connections/${connectionId}/oauth/start`)
      .set('Authorization', bearer(stranger))
      .expect(404);
    await request(app.getHttpServer())
      .get(`${BASE}/oauth/authorizations/not-found`)
      .set('Authorization', bearer(token))
      .expect(404);
  });

  it('discovers draft models with bounded classification and never persists drafts', async () => {
    const token = await tokenFor(userId, userEmail);
    const unsupported = await request(app.getHttpServer())
      .post(`${BASE}/discover-models`)
      .set('Authorization', bearer(token))
      .send({
        baseUrl: 'https://gateway.example/v1',
        protocol: 'bedrock-converse-stream',
      })
      .expect(200);
    expect(unsupported.body).toMatchObject({
      supported: false,
      ok: false,
      classification: 'discovery_not_supported',
    });
    const blocked = await request(app.getHttpServer())
      .post(`${BASE}/discover-models`)
      .set('Authorization', bearer(token))
      .send({
        baseUrl: 'http://127.0.0.1:11434/v1',
        protocol: 'openai-completions',
        apiKey: 'sk-draft-secret',
      })
      .expect(200);
    expect(blocked.body).toMatchObject({
      supported: true,
      ok: false,
      classification: 'endpoint_blocked',
    });
    expect(JSON.stringify(blocked.body)).not.toContain('sk-draft-secret');
  });
});
