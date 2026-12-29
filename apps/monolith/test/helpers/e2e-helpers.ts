import {
  Test,
  type TestingModule,
  type TestingModuleBuilder,
} from '@nestjs/testing';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import * as argon2 from 'argon2';

import { AppModule } from '../../src/app.module.js';
import { ARGON2_OPTIONS } from '../../src/modules/auth/index.js';
import type { ChallengeState } from '../../src/modules/auth/domain/challenge/challenge.js';
import { deriveCodeHash } from '../../src/modules/auth/domain/challenge/verification-code.js';
import { setupApp } from '../../src/setup-app.js';
import { PrismaService } from '../../src/prisma/index.js';
import { ConfigKey } from '../../src/config/env/config-keys.enum.js';
import { UserStatus } from '../../src/common/contracts/prisma.js';
import { all } from '@prisma/orm-postgres/orm-client';

// ── Constants ──────────────────────────────────────────────────

export const AUTHORIZATION_HEADER = 'Authorization';
export const BEARER_AUTH_SCHEME = 'Bearer';
const VERIFICATION_CODE_TTL_MS = 5 * 60 * 1000;

// ── E2E Test App Setup ─────────────────────────────────────────

/** Convenience type alias for a NestJS Fastify app wired to the supertest App type. */
export type E2eApp = NestFastifyApplication;

/**
 * One builder mutation applied to the testing module before compilation.
 *
 * Lets a spec substitute a provider (a fake LLM, a fixed clock) without
 * re-implementing the app bootstrap, so guards, filters and parsers stay
 * identical to production.
 */
export type TestModuleOverride = (
  builder: TestingModuleBuilder,
) => TestingModuleBuilder;

export interface E2eTestContext {
  app: E2eApp;
  prisma: PrismaService;
  jwtService: JwtService;
  configService: ConfigService;
}

/**
 * Creates a full NestJS testing application wired to AppModule.
 * Call `cleanupDatabase(ctx.prisma)` afterwards to reset state,
 * and `await ctx.app.close()` in afterAll.
 */
export async function createTestApp(
  overrides: readonly TestModuleOverride[] = [],
): Promise<E2eTestContext> {
  // `overrideProvider` mutates the builder, so overrides are applied in order
  // rather than pre-built into one call.
  let builder = Test.createTestingModule({ imports: [AppModule] });
  for (const override of overrides) {
    builder = override(builder);
  }
  const moduleFixture: TestingModule = await builder.compile();

  const configService = moduleFixture.get(ConfigService);
  const trustProxy =
    configService.get<boolean>(`${ConfigKey.App}.trustProxy`) ?? false;

  const app: E2eApp =
    moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ trustProxy }),
      // bodyParser: false — same as main.ts; setupApp() registers the JSON
      // content-type parser manually so an absent body is accepted and
      // malformed JSON maps to 400 Problem Details rather than a 500.
      { bodyParser: false },
    );
  await setupApp(app, configService);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const prisma = app.get(PrismaService);
  const jwtService = app.get(JwtService);

  return { app, prisma, jwtService, configService };
}

// ── Database Cleanup ───────────────────────────────────────────

/**
 * Delete all user-related rows in foreign-key-safe order.
 * This avoids test pollution when multiple E2E suites share the same DB.
 */
export async function cleanupDatabase(prisma: PrismaService): Promise<void> {
  // 1. Leaf tables with FK to parent user-tables
  await prisma.orm.UserSuggestionFeedback.where(all()).deleteAndCount();
  await prisma.orm.UserReportInsightFeedback.where(all()).deleteAndCount();
  await prisma.orm.UserSuggestion.where(all()).deleteAndCount();
  await prisma.orm.UserSuggestionBaseline.where(all()).deleteAndCount();
  await prisma.orm.UserRecordAttachment.where(all()).deleteAndCount();
  await prisma.orm.Trail.where(all()).deleteAndCount();
  await prisma.orm.AssistantMessage.where(all()).deleteAndCount();
  await prisma.orm.UserReminderDelivery.where(all()).deleteAndCount();

  // 2. Tables that depend on other user-tables
  await prisma.orm.MedStock.where(all()).deleteAndCount();
  await prisma.orm.MedTaper.where(all()).deleteAndCount();
  await prisma.orm.LabResult.where(all()).deleteAndCount();
  await prisma.orm.LabReport.where(all()).deleteAndCount();
  await prisma.orm.Plan.where(all()).deleteAndCount();
  await prisma.orm.CycleEvent.where(all()).deleteAndCount();
  await prisma.orm.UserReminder.where(all()).deleteAndCount();
  await prisma.orm.UserDoseLog.where(all()).deleteAndCount();

  // 3. Direct user-child tables
  await prisma.orm.UserNotification.where(all()).deleteAndCount();
  await prisma.orm.ExportRequest.where(all()).deleteAndCount();
  await prisma.orm.UserSetting.where(all()).deleteAndCount();
  await prisma.orm.UserAllergy.where(all()).deleteAndCount();
  await prisma.orm.UserCondition.where(all()).deleteAndCount();
  await prisma.orm.UserCurrentMedicine.where(all()).deleteAndCount();
  await prisma.orm.UserRecord.where(all()).deleteAndCount();
  await prisma.orm.AssistantSummaryHistory.where(all()).deleteAndCount();
  await prisma.orm.AssistantConversation.where(all()).deleteAndCount();
  await prisma.orm.UserSession.where(all()).deleteAndCount();
  await prisma.orm.UserProfile.where(all()).deleteAndCount();
  await prisma.orm.Account.where(all()).deleteAndCount();

  // 4. Root table
  await prisma.orm.User.where(all()).deleteAndCount();
}

// ── Test User Factory ──────────────────────────────────────────

let userSeq = 0;

/**
 * Generate a unique email scoped to the current test run.
 */
export function uniqueEmail(prefix = 'e2e'): string {
  userSeq += 1;
  return `${prefix}${String(userSeq)}_${String(Date.now())}@example.com`;
}

export interface TestUser {
  id: string;
  email: string;
  nickname: string | null;
  status: UserStatus;
}

export interface RegisteredTestUser extends TestUser {
  accessToken: string;
  refreshToken: string;
}

/**
 * Create a minimal active test user and return its info.
 */
export async function createTestUser(
  prisma: PrismaService,
  email?: string,
  nickname?: string,
  password = 'LucentE2e!2345',
): Promise<TestUser> {
  const userEmail = email ?? uniqueEmail();
  const user = await prisma.orm.User.create({
    email: userEmail,
    nickname: nickname ?? 'E2eUser',
    status: UserStatus.active,
  });
  await prisma.orm.Account.create({
    id: randomUUID(),
    userId: user.id,
    providerId: 'credential',
    issuer: 'local:credential',
    accountId: user.id,
    password: await argon2.hash(password, ARGON2_OPTIONS),
  });
  return {
    id: user.id,
    // Email is nullable since OAuth-only accounts can omit it, but this
    // helper always creates a credential user with one.
    email: user.email ?? userEmail,
    nickname: user.nickname,
    status: user.status,
  };
}

/**
 * Seed a verification code directly into the cache, bypassing mail delivery.
 *
 * The stored value is the challenge **aggregate state** (`ChallengeState`), not
 * a bare hash: the attempt counter has to live in the same cache entry as the
 * code so that exhausting one is atomic with invalidating the other (see
 * `domain/challenge/challenge.ts`). Seeding a bare hash here would make
 * `verify()` read `attempts` off `undefined` and reject every code — which is
 * exactly what happened when S3 changed the stored shape and left these
 * fixtures behind.
 *
 * Kept in the shared helper so the shape has one definition in the test tree;
 * a fixture that hand-builds it will silently rot the next time it changes.
 */
export async function seedVerificationCode(
  ctx: E2eTestContext,
  scene: string,
  email: string,
  code: string,
  ttlMs = VERIFICATION_CODE_TTL_MS,
): Promise<void> {
  const cache = ctx.app.get(CACHE_MANAGER) as Cache;
  const state: ChallengeState = {
    scene,
    email,
    codeHash: deriveCodeHash(code, scene, email),
    attempts: 0,
    issuedAtMs: Date.now(),
  };
  await cache.set(`vcode:${scene}:${email}`, state, ttlMs);
}

/**
 * Register a credential user through the public auth API so that the account
 * has a valid credential password and an accounts credential record.
 */
export async function registerTestUser(
  ctx: E2eTestContext,
  email?: string,
  password = 'LucentE2e!2345',
  nickname = 'RegisteredUser',
): Promise<RegisteredTestUser> {
  const userEmail = email ?? uniqueEmail('registered');
  const code = '123456';
  await seedVerificationCode(ctx, 'register', userEmail, code);

  const res = await request(ctx.app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({
      email: userEmail,
      password,
      code,
      nickname,
    })
    .expect(201);

  const body = res.body as {
    user: { id: string; email: string; nickname: string | null };
    tokens: { accessToken: string; refreshToken: string };
  };
  const { user, tokens } = body;
  return {
    id: user.id,
    email: user.email,
    nickname: user.nickname,
    status: UserStatus.active,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
  };
}

// ── JWT Helpers ────────────────────────────────────────────────

/**
 * Create a signed access token for the given user.
 */
export async function createAccessToken(
  jwtService: JwtService,
  configService: ConfigService,
  userId: string,
  email: string,
): Promise<string> {
  const jwtCfg = configService.getOrThrow<{
    accessSecret: string;
    accessTtl: number;
    issuer: string;
    audience: string;
  }>(ConfigKey.Jwt);

  return jwtService.signAsync(
    { sub: userId, email, status: 'active' },
    {
      secret: jwtCfg.accessSecret,
      expiresIn: jwtCfg.accessTtl,
      algorithm: 'HS512' as const,
      issuer: jwtCfg.issuer,
      audience: jwtCfg.audience,
    },
  );
}

// ── HTTP Helpers ───────────────────────────────────────────────

/**
 * Format a Bearer token string.
 */
export function bearer(token: string): string {
  return `${BEARER_AUTH_SCHEME} ${token}`;
}

/**
 * Assert that `body` is non-null and return it typed.
 */
export function expectData<T>(body: T): T {
  expect(body).toBeDefined();
  return body;
}

/**
 * Assert that a value is defined and return it typed, or throw.
 */
export function expectDefined<T>(
  value: T | undefined | null,
  message: string,
): T {
  expect(value).toBeDefined();
  if (value === undefined || value === null) {
    throw new Error(message);
  }
  return value;
}
