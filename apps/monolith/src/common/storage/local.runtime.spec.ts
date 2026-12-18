import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { LocalStorageRuntime } from './local.runtime.js';

function buildConfigService(root: string): ConfigService {
  const values: Record<string, unknown> = {
    STORAGE_LOCAL_DIR: root,
    STORAGE_LOCAL_PUBLIC_BASE_URL: 'https://files.example',
    STORAGE_LOCAL_MAX_UPLOAD_BYTES: 1024,
    STORAGE_LOCAL_UPLOAD_EXPIRES_SECONDS: 600,
    STORAGE_LOCAL_DOWNLOAD_EXPIRES_SECONDS: 600,
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('LocalStorageRuntime', () => {
  it('round-trips uploaded bytes and refuses path traversal keys', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lucent-storage-'));
    try {
      const runtime = new LocalStorageRuntime(buildConfigService(root));
      await runtime.uploadBuffer({
        objectKey: 'attachments/u/a.png',
        contentType: 'image/png',
        body: Buffer.from('local-bytes'),
      });
      const bytes = await runtime.downloadBuffer('attachments/u/a.png');
      expect(bytes.toString('utf8')).toBe('local-bytes');
      await expect(runtime.downloadBuffer('../escape.png')).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('deletes an object idempotently and refuses traversal keys', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lucent-storage-'));
    try {
      const runtime = new LocalStorageRuntime(buildConfigService(root));
      await runtime.uploadBuffer({
        objectKey: 'files/u/a.png',
        contentType: 'image/png',
        body: Buffer.from('local-bytes'),
      });
      await runtime.deleteObject('files/u/a.png');
      await expect(runtime.downloadBuffer('files/u/a.png')).rejects.toThrow();
      await expect(
        runtime.deleteObject('files/u/a.png'),
      ).resolves.toBeUndefined();
      await expect(runtime.deleteObject('../escape.png')).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
