import request from 'supertest';
import {
  bearer,
  cleanupDatabase,
  createAccessToken,
  createTestApp,
  createTestUser,
} from '../../helpers/e2e-helpers.js';
import type { E2eApp, E2eTestContext } from '../../helpers/e2e-helpers.js';
import { ObjectStorageRuntime } from '../../../src/common/storage/object-storage.runtime.js';

const BASE = '/api/v1/user/files';

describe('Delete uploaded file object API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;
  let userId: string;
  let userEmail: string;
  let otherUserId: string;
  let otherUserEmail: string;
  const deletedKeys: string[] = [];

  beforeAll(async () => {
    const fakeStorage = {
      provider: 'local',
      getConfig: () => ({
        provider: 'local',
        bucket: 'local',
        region: 'local',
        publicBaseUrl: 'https://files.example',
        uploadExpiresSeconds: 600,
        maxUploadBytes: 1024,
        downloadExpiresSeconds: 600,
      }),
      isConfigured: () => true,
      createSignedPutUrl: () => Promise.resolve('https://put.example/upload'),
      createSignedGetUrl: () => Promise.resolve('https://get.example/file'),
      uploadBuffer: () => Promise.resolve(),
      downloadBuffer: () => Promise.reject(new Error('NoSuchKey')),
      deleteObject: (key: string) => {
        deletedKeys.push(key);
        return Promise.resolve();
      },
    };
    ctx = await createTestApp([
      (builder) =>
        builder.overrideProvider(ObjectStorageRuntime).useValue(fakeStorage),
    ]);
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);
    const user = await createTestUser(ctx.prisma, undefined, 'DeleteFileUser');
    userId = user.id;
    userEmail = user.email;
    const other = await createTestUser(
      ctx.prisma,
      undefined,
      'OtherDeleteFileUser',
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

  it('requires authentication and a non-empty objectKey', async () => {
    await request(app.getHttpServer())
      .delete(`${BASE}/object`)
      .query({ objectKey: `files/${userId}/avatar.jpg` })
      .expect(401);
    const token = await tokenFor(userId, userEmail);
    await request(app.getHttpServer())
      .delete(`${BASE}/object`)
      .set('Authorization', bearer(token))
      .expect(400);
  });

  it('deletes an owned object and hides another user object as 404', async () => {
    const token = await tokenFor(userId, userEmail);
    const otherToken = await tokenFor(otherUserId, otherUserEmail);
    const ownedKey = `files/${userId}/avatar.jpg`;

    await request(app.getHttpServer())
      .delete(`${BASE}/object`)
      .query({ objectKey: ownedKey })
      .set('Authorization', bearer(otherToken))
      .expect(404);
    expect(deletedKeys).not.toContain(ownedKey);

    await request(app.getHttpServer())
      .delete(`${BASE}/object`)
      .query({ objectKey: `files/${userId}/../${otherUserId}/a.jpg` })
      .set('Authorization', bearer(token))
      .expect(404);
    expect(deletedKeys).not.toContain(ownedKey);

    await request(app.getHttpServer())
      .delete(`${BASE}/object`)
      .query({ objectKey: ownedKey })
      .set('Authorization', bearer(token))
      .expect(204);
    expect(deletedKeys).toContain(ownedKey);
  });
});
