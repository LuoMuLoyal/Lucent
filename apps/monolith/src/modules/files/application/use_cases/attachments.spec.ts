import { describe, expect, it, vi } from 'vitest';
import { FileAttachmentsService } from './attachments.js';
import { detectImageMimeType } from '../../domain/attachment.js';
import type { AttachmentRecord } from '../../domain/attachment.js';
import type {
  ResultAsync,
  DomainFailure,
} from '../../../../common/result/index.js';
import type { Result } from 'neverthrow';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('payload'),
]);

async function unwrap<T>(result: ResultAsync<T, DomainFailure>): Promise<T> {
  const settled: Result<T, DomainFailure> = await result;
  if (settled.isErr()) throw new Error(settled.error.code);
  return settled.value;
}

async function failureCode(
  result: ResultAsync<unknown, DomainFailure>,
): Promise<string> {
  const settled = await result;
  if (settled.isOk()) throw new Error('expected failure');
  return settled.error.code;
}

function makeService(records: AttachmentRecord[] = []) {
  const store = new Map(records.map((record) => [record.id, record]));
  let seq = 0;
  const repository = {
    create: vi.fn(
      (input: {
        userId: string;
        objectKey: string;
        contentType: string;
        sizeBytes: number;
      }) => {
        seq += 1;
        const record: AttachmentRecord = {
          id: `a${String(seq)}`,
          userId: input.userId,
          objectKey: input.objectKey,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          status: 'pending',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        store.set(record.id, record);
        return Promise.resolve(record);
      },
    ),
    findOwned: vi.fn((userId: string, id: string) => {
      const record = store.get(id);
      return Promise.resolve(
        record != null && record.userId === userId ? record : null,
      );
    }),
    findOwnedMany: vi.fn((userId: string, ids: readonly string[]) =>
      Promise.resolve(
        ids.flatMap((id) => {
          const record = store.get(id);
          return record != null && record.userId === userId ? [record] : [];
        }),
      ),
    ),
    updateVerified: vi.fn(
      (
        userId: string,
        id: string,
        patch: {
          contentType: string;
          sizeBytes: number;
          status: 'pending' | 'ready' | 'failed';
        },
      ) => {
        const record = store.get(id);
        if (record == null || record.userId !== userId)
          return Promise.resolve(null);
        const updated: AttachmentRecord = {
          ...record,
          contentType: patch.contentType,
          sizeBytes: patch.sizeBytes,
          status: patch.status,
        };
        store.set(id, updated);
        return Promise.resolve(updated);
      },
    ),
  };
  const bytesByKey = new Map<string, Buffer>();
  const runtime = {
    isConfigured: () => true,
    getConfig: () => ({
      provider: 'local',
      bucket: 'local',
      region: 'local',
      publicBaseUrl: 'https://files.example',
      uploadExpiresSeconds: 600,
      maxUploadBytes: 1024 * 1024,
      downloadExpiresSeconds: 600,
    }),
    createSignedPutUrl: vi.fn(() => Promise.resolve('https://put.example')),
    createSignedGetUrl: vi.fn(() => Promise.resolve('https://get.example')),
    uploadBuffer: vi.fn(),
    downloadBuffer: vi.fn((key: string) => {
      const bytes = bytesByKey.get(key);
      return bytes == null
        ? Promise.reject(new Error('NoSuchKey'))
        : Promise.resolve(bytes);
    }),
  };
  const service = new FileAttachmentsService(
    repository as never,
    runtime as never,
  );
  return { service, repository, runtime, bytesByKey, store };
}

describe('FileAttachmentsService', () => {
  it('creates a private upload intent and rejects unsupported types or oversized files', async () => {
    const { service, runtime } = makeService();
    const created = await unwrap(
      service.createUpload('u1', { contentType: 'image/png', sizeBytes: 100 }),
    );
    expect(created).toMatchObject({
      attachmentId: 'a1',
      contentType: 'image/png',
      sizeBytes: 100,
      uploadUrl: 'https://put.example',
      maxSizeBytes: 1024 * 1024,
    });
    expect(runtime.createSignedPutUrl).toHaveBeenCalledWith(
      expect.objectContaining({ contentType: 'image/png' }),
    );
    expect(
      await failureCode(
        service.createUpload('u1', {
          contentType: 'application/pdf',
          sizeBytes: 10,
        }),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(
      await failureCode(
        service.createUpload('u1', {
          contentType: 'image/png',
          sizeBytes: 2 * 1024 * 1024,
        }),
      ),
    ).toBe('VALIDATION_FAILED');
  });

  it('re-verifies uploaded bytes, rejects spoofed/mismatched MIME, and returns a signed URL only for the owner', async () => {
    const { service, bytesByKey, store } = makeService();
    const upload = await unwrap(
      service.createUpload('u1', { contentType: 'image/jpeg', sizeBytes: 50 }),
    );
    const record = store.get(upload.attachmentId);
    expect(record).toBeDefined();
    bytesByKey.set(record?.objectKey ?? '', PNG);
    const completed = await unwrap(
      service.completeUpload('u1', upload.attachmentId),
    );
    expect(completed.contentType).toBe('image/png');
    expect(completed.url).toBe('https://get.example');
    expect(
      await failureCode(service.getAttachment('u2', upload.attachmentId)),
    ).toBe('RESOURCE_NOT_FOUND');
    expect(
      (await unwrap(service.getAttachment('u1', upload.attachmentId))).id,
    ).toBe(upload.attachmentId);

    const spoof = await unwrap(
      service.createUpload('u1', { contentType: 'image/png', sizeBytes: 50 }),
    );
    const spoofRecord = store.get(spoof.attachmentId);
    bytesByKey.set(
      spoofRecord?.objectKey ?? '',
      Buffer.from('not an image at all!'),
    );
    expect(
      await failureCode(service.completeUpload('u1', spoof.attachmentId)),
    ).toBe('VALIDATION_FAILED');
    expect(store.get(spoof.attachmentId)?.status).toBe('failed');
    expect(
      await failureCode(service.getAttachment('u1', spoof.attachmentId)),
    ).toBe('RESOURCE_NOT_FOUND');
  });

  it('loads ready attachments for model input with ownership, duplicate, per-message, and total-size checks', async () => {
    const ready = (
      id: string,
      userId = 'u1',
      sizeBytes = 10,
    ): AttachmentRecord => ({
      id,
      userId,
      objectKey: `attachments/${userId}/${id}.png`,
      contentType: 'image/png',
      sizeBytes,
      status: 'ready',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const other = ready('other', 'u2');
    const first = ready('a1');
    const second = ready('a2');
    const { service, bytesByKey } = makeService([first, second, other]);
    bytesByKey.set(first.objectKey, PNG);
    bytesByKey.set(second.objectKey, PNG);
    const loaded = await unwrap(service.loadForModel('u1', ['a1', 'a2']));
    expect(loaded.map((item) => item.id)).toEqual(['a1', 'a2']);
    expect(loaded[0]?.dataBase64).toBe(PNG.toString('base64'));
    expect(await failureCode(service.loadForModel('u1', ['a1', 'a1']))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      await failureCode(
        service.loadForModel('u1', ['a1', 'a2', 'a3', 'a4', 'a5']),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(await failureCode(service.loadForModel('u1', ['other']))).toBe(
      'VALIDATION_FAILED',
    );
    const bigA = ready('big-a', 'u1', 11 * 1024 * 1024);
    const bigB = ready('big-b', 'u1', 11 * 1024 * 1024);
    const bigService = makeService([bigA, bigB]);
    expect(
      await failureCode(
        bigService.service.loadForModel('u1', ['big-a', 'big-b']),
      ),
    ).toBe('VALIDATION_FAILED');
  });

  it('detects image magic bytes without trusting fixed offsets', () => {
    expect(detectImageMimeType(PNG)).toBe('image/png');
    expect(
      detectImageMimeType(
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ),
    ).toBe('image/jpeg');
    expect(detectImageMimeType(Buffer.from('GIF89a000000'))).toBe('image/gif');
    expect(detectImageMimeType(Buffer.from('RIFF0000WEBP'))).toBe('image/webp');
    expect(detectImageMimeType(Buffer.from('hello world!'))).toBeNull();
  });
});
