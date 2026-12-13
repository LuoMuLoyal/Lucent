import request from 'supertest';

import {
  bearer,
  cleanupDatabase,
  createAccessToken,
  createTestApp,
  createTestUser,
} from '../../helpers/e2e-helpers.js';
import type { E2eApp, E2eTestContext } from '../../helpers/e2e-helpers.js';

const CONNECTORS_PATH = '/api/v1/connectors';
const SKILLS_PATH = '/api/v1/skills';

describe('Connectors API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;
  let userId: string;
  let userEmail: string;
  let otherUserId: string;
  let otherUserEmail: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);

    const user = await createTestUser(ctx.prisma, undefined, 'ConnectorUser');
    userId = user.id;
    userEmail = user.email;
    const other = await createTestUser(
      ctx.prisma,
      undefined,
      'OtherConnectorUser',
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

  it('rejects a page size above 100', async () => {
    const token = await tokenFor(userId, userEmail);
    await request(app.getHttpServer())
      .get(`${CONNECTORS_PATH}?limit=101`)
      .set('Authorization', bearer(token))
      .expect(400);
  });

  it('hides another user connector on read, update, and delete', async () => {
    const owner = await tokenFor(userId, userEmail);
    const created = await request(app.getHttpServer())
      .post(CONNECTORS_PATH)
      .set('Authorization', bearer(owner))
      .send({
        slug: 'notes',
        displayName: 'Notes',
        url: 'http://127.0.0.1:1/mcp',
        transport: 'streamable-http',
        authMode: 'none',
      })
      .expect(201);

    const id = created.body.id as string;
    const stranger = await tokenFor(otherUserId, otherUserEmail);

    await request(app.getHttpServer())
      .get(`${CONNECTORS_PATH}/${id}/tools`)
      .set('Authorization', bearer(stranger))
      .expect(404);
    await request(app.getHttpServer())
      .patch(`${CONNECTORS_PATH}/${id}`)
      .set('Authorization', bearer(stranger))
      .send({ displayName: 'Stolen' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`${CONNECTORS_PATH}/${id}`)
      .set('Authorization', bearer(stranger))
      .expect(404);

    const ownList = await request(app.getHttpServer())
      .get(CONNECTORS_PATH)
      .set('Authorization', bearer(owner))
      .expect(200);
    const ownItems = ownList.body as { items: { id: string }[] };
    expect(ownItems.items.map((item) => item.id)).toContain(id);

    const otherList = await request(app.getHttpServer())
      .get(CONNECTORS_PATH)
      .set('Authorization', bearer(stranger))
      .expect(200);
    const otherItems = otherList.body as { items: { id: string }[] };
    expect(otherItems.items).toEqual([]);
  });

  it('rejects stdio import entries without failing remote ones', async () => {
    const token = await tokenFor(userId, userEmail);
    const response = await request(app.getHttpServer())
      .post(`${CONNECTORS_PATH}/import`)
      .set('Authorization', bearer(token))
      .send({
        mcpServers: {
          remote_notes: {
            url: 'http://127.0.0.1:1/mcp',
            type: 'http',
          },
          playwright: {
            command: 'npx',
            args: ['-y', '@playwright/mcp'],
          },
        },
      })
      .expect(201);

    const body = response.body as {
      items: { slug: string; status: string; lastError: string | null }[];
      rejected: { name: string; reason: string }[];
    };
    expect(body.rejected).toEqual([
      {
        name: 'playwright',
        reason: 'Lucent only supports remote URL MCP servers.',
      },
    ]);
    expect(body.items.map((item) => item.slug)).toContain('remote_notes');
    for (const item of body.items) {
      expect(
        item.lastError === null || typeof item.lastError === 'string',
      ).toBe(true);
    }
  });

  it('probes a connector and exposes get/export fields', async () => {
    const token = await tokenFor(userId, userEmail);
    const created = await request(app.getHttpServer())
      .post(CONNECTORS_PATH)
      .set('Authorization', bearer(token))
      .send({
        slug: 'probe_target',
        displayName: 'Probe Target',
        url: 'http://127.0.0.1:1/mcp',
        transport: 'streamable-http',
        authMode: 'none',
        toolDenyList: ['secret_tool'],
        timeoutMs: 5_000,
      })
      .expect(201);

    const id = created.body.id as string;
    expect(created.body).toMatchObject({
      hasCredential: false,
      toolDenyList: ['secret_tool'],
      timeoutMs: 5_000,
      status: 'unreachable',
    });
    expect(
      typeof created.body.lastError === 'string' ||
        created.body.lastError === null,
    ).toBe(true);

    const got = await request(app.getHttpServer())
      .get(`${CONNECTORS_PATH}/${id}`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(got.body.id).toBe(id);

    const probed = await request(app.getHttpServer())
      .post(`${CONNECTORS_PATH}/${id}/probe`)
      .set('Authorization', bearer(token))
      .expect(201);
    expect(probed.body).toMatchObject({
      ok: false,
      status: 'unreachable',
      toolsPreserved: true,
    });
    expect(probed.body.connector.id).toBe(id);

    const exported = await request(app.getHttpServer())
      .get(`${CONNECTORS_PATH}/export`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(exported.body.mcpServers.probe_target).toMatchObject({
      url: 'http://127.0.0.1:1/mcp',
    });
  });

  it('hides another user skill', async () => {
    const owner = await tokenFor(userId, userEmail);
    const created = await request(app.getHttpServer())
      .post(SKILLS_PATH)
      .set('Authorization', bearer(owner))
      .send({
        slug: 'triage',
        name: '分诊',
        description: '先问清主诉',
        body: '先问清主诉，再建议下一步。',
      })
      .expect(201);

    const stranger = await tokenFor(otherUserId, otherUserEmail);
    await request(app.getHttpServer())
      .patch(`${SKILLS_PATH}/${created.body.id}`)
      .set('Authorization', bearer(stranger))
      .send({ name: 'Stolen' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`${SKILLS_PATH}/${created.body.id}`)
      .set('Authorization', bearer(stranger))
      .expect(404);
  });
});
