import type {
  AttachmentRecord,
  AttachmentStatus,
  AttachmentWrite,
} from '../../domain/attachment.js';

export abstract class FileAttachmentRepository {
  abstract create(input: AttachmentWrite): Promise<AttachmentRecord>;
  abstract findOwned(
    userId: string,
    id: string,
  ): Promise<AttachmentRecord | null>;
  abstract findOwnedMany(
    userId: string,
    ids: readonly string[],
  ): Promise<AttachmentRecord[]>;
  abstract updateVerified(
    userId: string,
    id: string,
    patch: {
      readonly contentType: string;
      readonly sizeBytes: number;
      readonly status: AttachmentStatus;
    },
  ): Promise<AttachmentRecord | null>;
}
