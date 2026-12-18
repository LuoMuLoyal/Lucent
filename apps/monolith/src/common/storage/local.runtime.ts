import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, normalize, resolve, sep } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import { DomainFailureException } from '../result/domain-failure.exception.js';
import { createDomainFailure } from '../result/domain-failure.js';
import {
  ObjectStorageRuntime,
  type ObjectStorageConfig,
  type SignedGetUrlInput,
  type SignedPutUrlInput,
  type UploadBufferInput,
} from './object-storage.runtime.js';

/**
 * Filesystem-backed object storage for self-host lite (no S3/COS process).
 *
 * Signed PUT/GET URLs point at `STORAGE_LOCAL_PUBLIC_BASE_URL` + object key.
 * Operators must expose that base (static file server or reverse proxy) to
 * the same paths written under `STORAGE_LOCAL_DIR`. Server-side
 * `uploadBuffer` writes directly to disk.
 */
@Injectable()
export class LocalStorageRuntime extends ObjectStorageRuntime {
  readonly provider = 'local' as const;
  private readonly logger = new Logger(LocalStorageRuntime.name);
  private readonly rootDir: string;
  private readonly publicBaseUrl: string;
  private readonly maxUploadBytes: number;
  private readonly uploadExpiresSeconds: number;
  private readonly downloadExpiresSeconds: number;

  constructor(configService: ConfigService) {
    super();
    this.rootDir = resolve(
      (configService.get<string>(EnvKey.STORAGE_LOCAL_DIR) ?? '').trim() ||
        './data/object-storage',
    );
    this.publicBaseUrl = (
      configService.get<string>(EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL) ?? ''
    )
      .trim()
      .replace(/\/+$/, '');
    this.maxUploadBytes =
      configService.get<number>(EnvKey.STORAGE_LOCAL_MAX_UPLOAD_BYTES) ??
      10_485_760;
    this.uploadExpiresSeconds =
      configService.get<number>(EnvKey.STORAGE_LOCAL_UPLOAD_EXPIRES_SECONDS) ??
      600;
    this.downloadExpiresSeconds =
      configService.get<number>(
        EnvKey.STORAGE_LOCAL_DOWNLOAD_EXPIRES_SECONDS,
      ) ?? 600;
    if (!this.publicBaseUrl) {
      this.logger.warn(
        `${EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL} is empty; local signed URLs will be unusable.`,
      );
    }
  }

  getConfig(): ObjectStorageConfig {
    return {
      provider: this.provider,
      bucket: 'local',
      region: 'local',
      publicBaseUrl: this.publicBaseUrl,
      uploadExpiresSeconds: this.uploadExpiresSeconds,
      maxUploadBytes: this.maxUploadBytes,
      downloadExpiresSeconds: this.downloadExpiresSeconds,
    };
  }

  isConfigured(): boolean {
    return this.publicBaseUrl.length > 0;
  }

  createSignedPutUrl(input: SignedPutUrlInput): Promise<string> {
    this.assertConfigured();
    const expires = Math.floor(Date.now() / 1000) + this.uploadExpiresSeconds;
    return Promise.resolve(
      `${this.publicBaseUrl}/${this.encodeKey(input.objectKey)}?expires=${String(expires)}&method=PUT`,
    );
  }

  createSignedGetUrl(input: SignedGetUrlInput): Promise<string> {
    this.assertConfigured();
    const expires = Math.floor(Date.now() / 1000) + this.downloadExpiresSeconds;
    return Promise.resolve(
      `${this.publicBaseUrl}/${this.encodeKey(input.objectKey)}?expires=${String(expires)}&method=GET&audience=${input.audience}`,
    );
  }

  async uploadBuffer(input: UploadBufferInput): Promise<void> {
    if (input.body.byteLength > this.maxUploadBytes) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'validation',
          code: 'VALIDATION_FAILED',
          detail: `Upload exceeds maxUploadBytes (${String(this.maxUploadBytes)})`,
        }),
      );
    }
    const absolute = this.resolveObjectPath(input.objectKey);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, input.body);
  }

  async downloadBuffer(objectKey: string): Promise<Buffer> {
    const absolute = this.resolveObjectPath(objectKey);
    return readFile(absolute);
  }

  async deleteObject(objectKey: string): Promise<void> {
    const absolute = this.resolveObjectPath(objectKey);
    try {
      await unlink(absolute);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'dependency',
          code: 'DEPENDENCY_UNAVAILABLE',
          detail: `STORAGE_PROVIDER=local requires ${EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL}`,
        }),
      );
    }
  }

  private encodeKey(objectKey: string): string {
    return objectKey
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
  }

  private resolveObjectPath(objectKey: string): string {
    const normalizedKey = objectKey.replace(/^\/+/, '').replace(/\0/g, '');
    const absolute = resolve(this.rootDir, normalizedKey);
    const rootWithSep = this.rootDir.endsWith(sep)
      ? this.rootDir
      : `${this.rootDir}${sep}`;
    if (
      absolute !== this.rootDir &&
      !normalize(absolute).startsWith(normalize(rootWithSep))
    ) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'validation',
          code: 'VALIDATION_FAILED',
          detail: 'objectKey escapes STORAGE_LOCAL_DIR',
        }),
      );
    }
    return absolute;
  }
}
