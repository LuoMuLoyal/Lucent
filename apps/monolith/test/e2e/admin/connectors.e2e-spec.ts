import request from 'supertest';
import { AdminRole } from '#generated/prisma/client.js';
import {
  bearer,
  cleanupDatabase,
  createAccessToken,
  createTestApp,
  createTestUser,
  uniqueEmail,
} from '../../helpers/e2e-helpers.js';
import type {
  E2eApp,
  E2eTestContext,
  TestUser,
} from '../../helpers/e2e-helpers.js';

const CONNECTORS_PATH = '/api/v1/admin/connectors';
const SKILLS_PATH = '/api/v1/admin/skills';

describe('Admin connectors and skills API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;

  let opsAdmin: TestUser;
  let opsToken: string;
  let editor: TestUser;
  let editorToken: string;
  let owner: TestUser;
  let connectorId: string;
  let skillId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);

    opsAdmin = await createTestUser(ctx.prisma, uniqueEmail('cx-ops'), 'CxOps');
    await ctx.prisma.adminUser.create({
      data: { userId: opsAdmin.id, role: AdminRole.ADMIN },
    });
    opsToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      opsAdmin.id,
      opsAdmin.email,
    );

    editor = await createTestUser(ctx.prisma, uniqueEmail('cx-ed'), 'CxEd');
    await ctx.prisma.adminUser.create({
      data: { userId: editor.id, role: AdminRole.EDITOR },
    });
    editorToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      editor.id,
      editor.email,
    );

    owner = await createTestUser(ctx.prisma, uniqueEmail('cx-owner'), 'CxOwner');
    const connector = await ctx.prisma.userConnector.create({
      data: {
        userId: owner.id,
        slug: 'demo_mcp',
        displayName: 'Demo MCP',
        transport: 'streamable-http',
        url: 'https://example.com/mcp',
        authMode: 'none',
        enabled: true,
        lastStatus: 'ready',
      },
    });
    connectorId = connector.id;

    const skill = await ctx.prisma.userSkill.create({
      data: {
        userId: owner.id,
        slug: 'demo_skill',
        name: 'Demo skill',
        description: 'A short skill',
        body: 'Do useful things.',
        enabled: true,
      },
    });
    skillId = skill.id;
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await app.close();
  });

  it('lists connectors for ops:read and hides them from editors', async () => {
    await request(app.getHttpServer())
      .get(CONNECTORS_PATH)
      .set('Authorization', bearer(editorToken))
      .expect(403);

    const response = await request(app.getHttpServer())
      .get(CONNECTORS_PATH)
      .set('Authorization', bearer(opsToken))
      .expect(200);

    expect(response.body.total).toBeGreaterThanOrEqual(1);
    expect(response.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: connectorId,
          userId: owner.id,
          userEmail: owner.email,
          slug: 'demo_mcp',
          enabled: true,
          status: 'ready',
          hasCredential: false,
        }),
      ]),
    );
  });

  it('disables a connector with users:write', async () => {
    const response = await request(app.getHttpServer())
      .patch(`${CONNECTORS_PATH}/${connectorId}`)
      .set('Authorization', bearer(opsToken))
      .send({ enabled: false })
      .expect(200);

    expect(response.body.enabled).toBe(false);

    await request(app.getHttpServer())
      .patch(`${CONNECTORS_PATH}/${connectorId}`)
      .set('Authorization', bearer(editorToken))
      .send({ enabled: true })
      .expect(403);
  });

  it('lists and disables skills without returning the body text', async () => {
    const listed = await request(app.getHttpServer())
      .get(SKILLS_PATH)
      .set('Authorization', bearer(opsToken))
      .expect(200);

    expect(listed.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: skillId,
          slug: 'demo_skill',
          bodyChars: 'Do useful things.'.length,
          enabled: true,
        }),
      ]),
    );
    expect(JSON.stringify(listed.body)).not.toContain('Do useful things.');

    const patched = await request(app.getHttpServer())
      .patch(`${SKILLS_PATH}/${skillId}`)
      .set('Authorization', bearer(opsToken))
      .send({ enabled: false })
      .expect(200);
    expect(patched.body.enabled).toBe(false);
  });

  it('deletes connectors and skills', async () => {
    await request(app.getHttpServer())
      .delete(`${CONNECTORS_PATH}/${connectorId}`)
      .set('Authorization', bearer(opsToken))
      .expect(204);

    await request(app.getHttpServer())
      .get(`${CONNECTORS_PATH}/${connectorId}`)
      .set('Authorization', bearer(opsToken))
      .expect(404);

    await request(app.getHttpServer())
      .delete(`${SKILLS_PATH}/${skillId}`)
      .set('Authorization', bearer(opsToken))
      .expect(204);

    await request(app.getHttpServer())
      .get(`${SKILLS_PATH}/${skillId}`)
      .set('Authorization', bearer(opsToken))
      .expect(404);
  });
});
