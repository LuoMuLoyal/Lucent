import request from 'supertest';

import {
  createTestApp,
  cleanupDatabase,
  createTestUser,
  createAccessToken,
  bearer,
  expectData,
  seedVerificationCode,
  uniqueEmail,
} from '../../helpers/e2e-helpers.js';
import type {
  E2eTestContext,
  E2eApp,
  TestUser,
} from '../../helpers/e2e-helpers.js';
import { UserStatus } from '../../../src/common/contracts/prisma.js';

const ACCOUNT_PATH = '/api/v1/account';
const SET_PASSWORD_PATH = `${ACCOUNT_PATH}/set-password`;
const SEND_VERIFICATION_CODE_PATH = '/api/v1/auth/send-verification-code';
const LOGIN_PATH = '/api/v1/auth/login';

const TEST_PASSWORD = 'LucentE2e!2345';

interface AccountDto {
  id: string;
  email: string | null;
  nickname: string | null;
  avatar: string | null;
  emailVerifiedAt: string | null;
  hasPassword: boolean;
  lastLoginAt: string | null;
  linkedIdentities: Array<{
    id: string;
    provider: string;
    email: string | null;
    emailVerifiedAt: string | null;
    linkedAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

describe('Account API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;
  let user: TestUser;
  let accessToken: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);

    user = await createTestUser(ctx.prisma, undefined, 'AccountUser');
    accessToken = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      user.id,
      user.email,
    );
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await app.close();
  });

  // ════════════════════════════════════════════════════════════
  // Existing tests: GET /account + PATCH /account
  // ════════════════════════════════════════════════════════════

  describe('GET /api/v1/account', () => {
    it('should return 401 for unauthenticated request', async () => {
      await request(app.getHttpServer()).get(ACCOUNT_PATH).expect(401);
    });

    it('should return account profile for authenticated user', async () => {
      const res = await request(app.getHttpServer())
        .get(ACCOUNT_PATH)
        .set('Authorization', bearer(accessToken))
        .expect(200);

      const data = expectData(
        res.body as {
          id: string;
          email: string;
          nickname: string;
          hasPassword: boolean;
        },
      );
      expect(data.id).toBe(user.id);
      expect(data.email).toBe(user.email);
      expect(data.nickname).toBe('AccountUser');
      expect(data.hasPassword).toBe(true);
    });
  });

  describe('PATCH /api/v1/account', () => {
    it('should update nickname successfully', async () => {
      const res = await request(app.getHttpServer())
        .patch(ACCOUNT_PATH)
        .set('Authorization', bearer(accessToken))
        .send({ nickname: 'UpdatedName' })
        .expect(200);

      const data = expectData(res.body as { nickname: string });
      expect(data.nickname).toBe('UpdatedName');
    });

    it('should normalize empty string nickname to null', async () => {
      const res = await request(app.getHttpServer())
        .patch(ACCOUNT_PATH)
        .set('Authorization', bearer(accessToken))
        .send({ nickname: '' })
        .expect(200);

      const data = expectData(res.body as { nickname: string | null });
      expect(data.nickname).toBeNull();
    });

    it('should reject unauthenticated update request', async () => {
      await request(app.getHttpServer())
        .patch(ACCOUNT_PATH)
        .send({ nickname: 'Hacker' })
        .expect(401);
    });
  });

  // ════════════════════════════════════════════════════════════
  // POST /account/set-password — Set initial password for OAuth-only users
  // ════════════════════════════════════════════════════════════

  describe('POST /account/set-password', () => {
    it('should return 401 for unauthenticated request', async () => {
      await request(app.getHttpServer())
        .post(SET_PASSWORD_PATH)
        .send({ code: '123456', password: TEST_PASSWORD })
        .expect(401);
    });

    it('should set password for an OAuth-only user (no existing password)', async () => {
      // Create an OAuth-only user (no credential account)
      const oauthEmail = uniqueEmail('oauth-setpw');
      const oauthUser = await ctx.prisma.orm.User.create({
        email: oauthEmail,
        nickname: 'OAuthUser',
        status: UserStatus.active,
      });
      const oauthToken = await createAccessToken(
        ctx.jwtService,
        ctx.configService,
        oauthUser.id,
        oauthUser.email!,
      );

      // Seed the challenge state directly; mail delivery is not under test here.
      const code = '123456';
      await seedVerificationCode(ctx, 'set-password', oauthEmail, code);

      // Set password
      await request(app.getHttpServer())
        .post(SET_PASSWORD_PATH)
        .set('Authorization', bearer(oauthToken))
        .send({ code, password: TEST_PASSWORD })
        .expect(204);

      // Verify user can now login with the new password
      await request(app.getHttpServer())
        .post(LOGIN_PATH)
        .send({ email: oauthEmail, password: TEST_PASSWORD })
        .expect(200);

      // Verify account shows hasPassword: true
      const accountRes = await request(app.getHttpServer())
        .get(ACCOUNT_PATH)
        .set('Authorization', bearer(oauthToken))
        .expect(200);

      const accountData = expectData(accountRes.body as AccountDto);
      expect(accountData.hasPassword).toBe(true);
    });

    it('should reject set-password when user already has a password (409)', async () => {
      // The main test user has a credential account
      const code = '123456';
      await seedVerificationCode(ctx, 'set-password', user.email, code);

      const res = await request(app.getHttpServer())
        .post(SET_PASSWORD_PATH)
        .set('Authorization', bearer(accessToken))
        .send({ code, password: TEST_PASSWORD })
        .expect(409);

      const body = res.body as Record<string, unknown>;
      expect(body['code']).toBe('RESOURCE_CONFLICT');
    });

    it('should reject set-password with non-existent verification code (400)', async () => {
      // Create another OAuth-only user
      const oauthEmail = uniqueEmail('oauth-bad-code');
      const oauthUser = await ctx.prisma.orm.User.create({
        email: oauthEmail,
        nickname: 'OAuthUser2',
        status: UserStatus.active,
      });
      const oauthToken = await createAccessToken(
        ctx.jwtService,
        ctx.configService,
        oauthUser.id,
        oauthUser.email!,
      );

      // Don't send a verification code — the code won't exist in cache
      await request(app.getHttpServer())
        .post(SET_PASSWORD_PATH)
        .set('Authorization', bearer(oauthToken))
        .send({
          code: '000000',
          password: TEST_PASSWORD,
        })
        .expect(400);
    });

    it('should reject set-password with wrong verification code (400)', async () => {
      // Create another OAuth-only user
      const oauthEmail = uniqueEmail('oauth-wrong-code');
      const oauthUser = await ctx.prisma.orm.User.create({
        email: oauthEmail,
        nickname: 'OAuthUser3',
        status: UserStatus.active,
      });
      const oauthToken = await createAccessToken(
        ctx.jwtService,
        ctx.configService,
        oauthUser.id,
        oauthUser.email!,
      );

      // Send a verification code so one exists in cache
      await request(app.getHttpServer())
        .post(SEND_VERIFICATION_CODE_PATH)
        .send({ email: oauthEmail, scene: 'set-password' })
        .expect(200);

      // Use a wrong code
      const res = await request(app.getHttpServer())
        .post(SET_PASSWORD_PATH)
        .set('Authorization', bearer(oauthToken))
        .send({
          code: '000000',
          password: TEST_PASSWORD,
        })
        .expect(400);

      const body = res.body as Record<string, unknown>;
      expect(body['code']).toBe('AUTH_VERIFICATION_CODE_MISMATCH');
    });

    it('should reject set-password with weak password (400)', async () => {
      const oauthEmail = uniqueEmail('oauth-weak-pw');
      const oauthUser = await ctx.prisma.orm.User.create({
        email: oauthEmail,
        nickname: 'OAuthUser4',
        status: UserStatus.active,
      });
      const oauthToken = await createAccessToken(
        ctx.jwtService,
        ctx.configService,
        oauthUser.id,
        oauthUser.email!,
      );

      await request(app.getHttpServer())
        .post(SET_PASSWORD_PATH)
        .set('Authorization', bearer(oauthToken))
        .send({
          code: '123456',
          password: 'weak',
        })
        .expect(400);
    });

    it('should reject set-password with missing fields (400)', async () => {
      await request(app.getHttpServer())
        .post(SET_PASSWORD_PATH)
        .set('Authorization', bearer(accessToken))
        .send({})
        .expect(400);
    });
  });
});
