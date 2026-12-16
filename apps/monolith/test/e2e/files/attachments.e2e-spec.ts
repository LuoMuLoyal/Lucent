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
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('payload'),
]);

describe('Private File Attachments API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;
  let userId: string;
  let userEmail: string;
  let otherUserId: string;
  let otherUserEmail: string;
  const bytesByKey = new Map<string, Buffer>();
  let lastKey = '';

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
      createSignedPutUrl: (input: { objectKey: string }) => {
        lastKey = input.objectKey;
        return Promise.resolve('https://put.example/upload');
      },
      createSignedGetUrl: () => Promise.resolve('https://get.example/file'),
      uploadBuffer: () => Promise.resolve(),
      downloadBuffer: (key: string) => {
        const bytes = bytesByKey.get(key);
        return bytes == null
          ? Promise.reject(new Error('NoSuchKey'))
          : Promise.resolve(bytes);
      },
    };
    ctx = await createTestApp([
      (builder) =>
        builder.overrideProvider(ObjectStorageRuntime).useValue(fakeStorage),
    ]);
    app = ctx.app;
    await cleanupDatabase(ctx.prisma);
    const user = await createTestUser(ctx.prisma, undefined, 'AttachmentUser');
    userId = user.id;
    userEmail = user.email;
    const other = await createTestUser(
      ctx.prisma,
      undefined,
      'OtherAttachmentUser',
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

  it('requires auth, validates upload types, verifies bytes, and hides another user attachment', async () => {
    await request(app.getHttpServer())
      .post(`${BASE}/attachments`)
      .send({})
      .expect(401);
    const token = await tokenFor(userId, userEmail);
    await request(app.getHttpServer())
      .post(`${BASE}/attachments`)
      .set('Authorization', bearer(token))
      .send({ contentType: 'application/pdf', sizeBytes: 10 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${BASE}/attachments`)
      .set('Authorization', bearer(token))
      .send({ contentType: 'image/png', sizeBytes: 2048 })
      .expect(400);

    const created = await request(app.getHttpServer())
      .post(`${BASE}/attachments`)
      .set('Authorization', bearer(token))
      .send({ contentType: 'image/png', sizeBytes: PNG.length })
      .expect(200);
    expect(created.body).toMatchObject({
      contentType: 'image/png',
      maxSizeBytes: 1024,
    });
    const attachmentId = created.body.attachmentId as string;
    // pending attachment is not readable yet
    await request(app.getHttpServer())
      .get(`${BASE}/attachments/${attachmentId}`)
      .set('Authorization', bearer(token))
      .expect(404);
    bytesByKey.set(lastKey, PNG);
    const completed = await request(app.getHttpServer())
      .post(`${BASE}/attachments/${attachmentId}/complete`)
      .set('Authorization', bearer(token))
      .expect(200);
    expect(completed.body).toMatchObject({
      id: attachmentId,
      contentType: 'image/png',
      sizeBytes: PNG.length,
      status: 'ready',
      url: 'https://get.example/file',
    });
    await request(app.getHttpServer())
      .get(`${BASE}/attachments/${attachmentId}`)
      .set('Authorization', bearer(token))
      .expect(200);

    const stranger = await tokenFor(otherUserId, otherUserEmail);
    await request(app.getHttpServer())
      .get(`${BASE}/attachments/${attachmentId}`)
      .set('Authorization', bearer(stranger))
      .expect(404);
    await request(app.getHttpServer())
      .post(`${BASE}/attachments/${attachmentId}/complete`)
      .set('Authorization', bearer(stranger))
      .expect(404);
  });

  it('rejects spoofed image bytes on completion', async () => {
    const token = await tokenFor(userId, userEmail);
    const created = await request(app.getHttpServer())
      .post(`${BASE}/attachments`)
      .set('Authorization', bearer(token))
      .send({ contentType: 'image/jpeg', sizeBytes: 100 })
      .expect(200);
    const attachmentId = created.body.attachmentId as string;
    bytesByKey.set(lastKey, Buffer.from('this is not actually an image'));
    await request(app.getHttpServer())
      .post(`${BASE}/attachments/${attachmentId}/complete`)
      .set('Authorization', bearer(token))
      .expect(400);
    await request(app.getHttpServer())
      .get(`${BASE}/attachments/${attachmentId}`)
      .set('Authorization', bearer(token))
      .expect(404);
  });
});
