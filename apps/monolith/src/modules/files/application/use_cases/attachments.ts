import { Injectable, Logger } from '@nestjs/common';
import { ALLOWED_IMAGE_TYPES } from '../../../../common/constants/mime-types.js';
import {
  ObjectStorageRuntime,
  createFlatObjectKey,
} from '../../../../common/index.js';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  ATTACHMENT_MAX_PER_MESSAGE,
  ATTACHMENT_MAX_TOTAL_BYTES,
  IMAGE_EXTENSION_BY_MIME,
  detectImageMimeType,
  type AttachmentRecord,
} from '../../domain/attachment.js';
import { FileAttachmentRepository } from '../ports/attachments.js';

export interface AttachmentUploadRequest {
  readonly contentType: string;
  readonly sizeBytes: number;
}

export interface AttachmentUploadResult {
  readonly attachmentId: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly uploadUrl: string;
  readonly headers: Record<string, string>;
  readonly expiresAt: string;
  readonly maxSizeBytes: number;
}

export interface AttachmentView {
  readonly id: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly status: 'ready';
  readonly url: string;
}

export interface AttachmentContent {
  readonly id: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly dataBase64: string;
}

@Injectable()
export class FileAttachmentsService {
  private readonly logger = new Logger(FileAttachmentsService.name);

  constructor(
    private readonly repository: FileAttachmentRepository,
    private readonly runtime: ObjectStorageRuntime,
  ) {}

  createUpload(
    userId: string,
    input: AttachmentUploadRequest,
  ): ResultAsync<AttachmentUploadResult, DomainFailure> {
    if (!this.runtime.isConfigured()) {
      return errAsync(this.storageUnavailable());
    }
    const config = this.runtime.getConfig();
    const contentType = input.contentType.trim().toLowerCase();
    if (
      !ALLOWED_IMAGE_TYPES.has(contentType) ||
      input.sizeBytes <= 0 ||
      input.sizeBytes > config.maxUploadBytes
    ) {
      return errAsync(this.validationFailed());
    }
    const extension = IMAGE_EXTENSION_BY_MIME[contentType] ?? '.bin';
    const objectKey = createFlatObjectKey('attachments', userId, extension);
    const headers = { 'Content-Type': contentType };
    return fromPromise(
      this.repository.create({
        userId,
        objectKey,
        contentType,
        sizeBytes: input.sizeBytes,
      }),
      (error) => this.storageFailure(error),
    ).andThen((record) =>
      fromPromise(
        this.runtime.createSignedPutUrl({ objectKey, contentType }),
        (error) => this.storageFailure(error),
      ).map((uploadUrl) => ({
        attachmentId: record.id,
        contentType,
        sizeBytes: input.sizeBytes,
        uploadUrl,
        headers,
        expiresAt: new Date(
          Date.now() + config.uploadExpiresSeconds * 1000,
        ).toISOString(),
        maxSizeBytes: config.maxUploadBytes,
      })),
    );
  }

  completeUpload(
    userId: string,
    attachmentId: string,
  ): ResultAsync<AttachmentView, DomainFailure> {
    return fromPromise(
      this.repository.findOwned(userId, attachmentId),
      (error) => this.storageFailure(error),
    ).andThen((record) => {
      if (record == null) return errAsync(this.notFound());
      if (record.status === 'ready') {
        return this.viewFor(record);
      }
      if (record.status === 'failed') {
        return errAsync(this.validationFailed());
      }
      return fromPromise(
        this.runtime.downloadBuffer(record.objectKey),
        (error) => this.storageFailure(error),
      ).andThen((bytes) => {
        const config = this.runtime.getConfig();
        if (bytes.byteLength <= 0 || bytes.byteLength > config.maxUploadBytes) {
          return this.markFailedAndReject(userId, record);
        }
        const detected = detectImageMimeType(bytes);
        if (detected == null || !ALLOWED_IMAGE_TYPES.has(detected)) {
          return this.markFailedAndReject(userId, record);
        }
        return fromPromise(
          this.repository.updateVerified(userId, record.id, {
            contentType: detected,
            sizeBytes: bytes.byteLength,
            status: 'ready',
          }),
          (error) => this.storageFailure(error),
        ).andThen((updated) =>
          updated == null ? errAsync(this.notFound()) : this.viewFor(updated),
        );
      });
    });
  }

  getAttachment(
    userId: string,
    attachmentId: string,
  ): ResultAsync<AttachmentView, DomainFailure> {
    return fromPromise(
      this.repository.findOwned(userId, attachmentId),
      (error) => this.storageFailure(error),
    ).andThen((record) => {
      if (record == null || record.status !== 'ready') {
        return errAsync(this.notFound());
      }
      return this.viewFor(record);
    });
  }

  /**
   * Loads verified private attachment bytes for one assistant turn. Ownership
   * and limit re-checks happen here, never trusting the client.
   */
  loadForModel(
    userId: string,
    attachmentIds: readonly string[],
  ): ResultAsync<readonly AttachmentContent[], DomainFailure> {
    if (attachmentIds.length === 0) return okAsync([]);
    const unique = [...new Set(attachmentIds)];
    if (
      unique.length !== attachmentIds.length ||
      unique.length > ATTACHMENT_MAX_PER_MESSAGE
    ) {
      return errAsync(
        createDomainFailure({
          kind: 'validation',
          code: 'VALIDATION_FAILED',
          detail: 'attachment_limits_exceeded',
        }),
      );
    }
    return fromPromise(this.repository.findOwnedMany(userId, unique), (error) =>
      this.storageFailure(error),
    ).andThen((records) => {
      if (records.length !== unique.length) {
        return errAsync(
          createDomainFailure({
            kind: 'validation',
            code: 'VALIDATION_FAILED',
            detail: 'attachment_unavailable',
          }),
        );
      }
      let total = 0;
      for (const record of records) {
        if (
          record.status !== 'ready' ||
          !ALLOWED_IMAGE_TYPES.has(record.contentType)
        ) {
          return errAsync(
            createDomainFailure({
              kind: 'validation',
              code: 'VALIDATION_FAILED',
              detail: 'attachment_unavailable',
            }),
          );
        }
        total += record.sizeBytes;
      }
      if (total > ATTACHMENT_MAX_TOTAL_BYTES) {
        return errAsync(
          createDomainFailure({
            kind: 'validation',
            code: 'VALIDATION_FAILED',
            detail: 'attachment_limits_exceeded',
          }),
        );
      }
      const ordered = unique.flatMap((id) => {
        const found = records.find((record) => record.id === id);
        return found == null ? [] : [found];
      });
      const chain: ResultAsync<AttachmentContent[], DomainFailure> = okAsync<
        AttachmentContent[],
        DomainFailure
      >([]);
      return ordered.reduce(
        (acc, record) =>
          acc.andThen((loaded) =>
            fromPromise(
              this.runtime.downloadBuffer(record.objectKey),
              (error) => this.storageFailure(error),
            ).map((bytes) => [
              ...loaded,
              {
                id: record.id,
                contentType: record.contentType,
                sizeBytes: record.sizeBytes,
                dataBase64: bytes.toString('base64'),
              },
            ]),
          ),
        chain,
      );
    });
  }

  private viewFor(
    record: AttachmentRecord,
  ): ResultAsync<AttachmentView, DomainFailure> {
    return fromPromise(
      this.runtime.createSignedGetUrl({
        objectKey: record.objectKey,
        audience: 'client',
      }),
      (error) => this.storageFailure(error),
    ).map((url) => ({
      id: record.id,
      contentType: record.contentType,
      sizeBytes: record.sizeBytes,
      status: 'ready' as const,
      url,
    }));
  }

  private markFailedAndReject(
    userId: string,
    record: AttachmentRecord,
  ): ResultAsync<AttachmentView, DomainFailure> {
    return fromPromise(
      this.repository.updateVerified(userId, record.id, {
        contentType: record.contentType,
        sizeBytes: record.sizeBytes,
        status: 'failed',
      }),
      (error) => this.storageFailure(error),
    ).andThen(() => errAsync(this.validationFailed()));
  }

  private validationFailed(): DomainFailure {
    return createDomainFailure({
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    });
  }

  private notFound(): DomainFailure {
    return createDomainFailure({
      kind: 'not_found',
      code: 'RESOURCE_NOT_FOUND',
    });
  }

  private storageUnavailable(): DomainFailure {
    return createDomainFailure({
      kind: 'dependency',
      code: 'DEPENDENCY_UNAVAILABLE',
    });
  }

  private storageFailure(error: unknown): DomainFailure {
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    const timeout =
      error instanceof Error &&
      (error.name === 'TimeoutError' ||
        error.name === 'AbortError' ||
        message.includes('timeout'));
    this.logger.warn(
      `File attachment storage operation failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return createDomainFailure({
      kind: 'dependency',
      code: timeout ? 'DEPENDENCY_TIMEOUT' : 'DEPENDENCY_UNAVAILABLE',
      cause: error,
    });
  }
}
