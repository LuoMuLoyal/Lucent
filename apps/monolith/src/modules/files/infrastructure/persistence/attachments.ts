import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  AttachmentRecord,
  AttachmentStatus,
} from '../../domain/attachment.js';
import { FileAttachmentRepository } from '../../application/ports/attachments.js';

@Injectable()
export class PrismaFileAttachments extends FileAttachmentRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(input: {
    readonly userId: string;
    readonly objectKey: string;
    readonly contentType: string;
    readonly sizeBytes: number;
  }): Promise<AttachmentRecord> {
    const row = await this.prisma.userFileAttachment.create({
      data: {
        userId: input.userId,
        objectKey: input.objectKey,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        status: 'pending',
      },
    });
    return toRecord(row);
  }

  async findOwned(
    userId: string,
    id: string,
  ): Promise<AttachmentRecord | null> {
    const row = await this.prisma.userFileAttachment.findFirst({
      where: { id, userId },
    });
    return row == null ? null : toRecord(row);
  }

  async findOwnedMany(
    userId: string,
    ids: readonly string[],
  ): Promise<AttachmentRecord[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.userFileAttachment.findMany({
      where: { userId, id: { in: [...ids] } },
    });
    return rows.map(toRecord);
  }

  async updateVerified(
    userId: string,
    id: string,
    patch: {
      readonly contentType: string;
      readonly sizeBytes: number;
      readonly status: AttachmentStatus;
    },
  ): Promise<AttachmentRecord | null> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return null;
    const row = await this.prisma.userFileAttachment.update({
      where: { id },
      data: {
        contentType: patch.contentType,
        sizeBytes: patch.sizeBytes,
        status: patch.status,
      },
    });
    return toRecord(row);
  }
}

function toRecord(row: {
  id: string;
  userId: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}): AttachmentRecord {
  const status: AttachmentStatus =
    row.status === 'ready' || row.status === 'failed' ? row.status : 'pending';
  return {
    id: row.id,
    userId: row.userId,
    objectKey: row.objectKey,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
