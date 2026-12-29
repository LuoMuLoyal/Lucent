import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/index.js';
import type { LegalDocument } from '../../../common/contracts/prisma.js';
import { AuditLogService } from '../../audit-log/index.js';
import type { AuditLogEntry } from '../../audit-log/services/audit-log.service.js';
import { unwrapResult } from '../../../common/result/index.js';
import { LegalService } from './documents.service.js';

export interface LegalDocAdminUpdate {
  titleZh?: string | undefined;
  titleEn?: string | undefined;
  contentZh?: string | undefined;
  contentEn?: string | undefined;
  isActive?: boolean | undefined;
}

type LegalDocAdminRow = Pick<
  LegalDocument,
  | 'docType'
  | 'titleZh'
  | 'titleEn'
  | 'contentZh'
  | 'contentEn'
  | 'isActive'
  | 'updatedAt'
>;

/**
 * The administration response schema types `updatedAt` as an ISO string, and
 * the serializer rejects a raw `Date` — so Prisma rows are converted here
 * rather than at the controller.
 */
function toAdminDocument(row: LegalDocAdminRow) {
  return { ...row, updatedAt: row.updatedAt.toISOString() };
}

@Injectable()
export class LegalAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly documents: LegalService,
  ) {}

  async list() {
    const rows = await this.prisma.orm.LegalDocument.select(
      'docType',
      'titleZh',
      'titleEn',
      'contentZh',
      'contentEn',
      'isActive',
      'updatedAt',
    )
      .orderBy((row) => row.docType.asc())
      .all();
    return rows.map(toAdminDocument);
  }

  async update(
    actorUserId: string,
    docType: string,
    input: LegalDocAdminUpdate,
  ) {
    const before = await this.prisma.orm.LegalDocument.where({ docType })
      .select('titleZh', 'titleEn', 'isActive', 'updatedAt')
      .first();
    if (before === null) return null;

    const data: {
      titleZh?: string;
      titleEn?: string;
      contentZh?: string;
      contentEn?: string;
      isActive?: boolean;
    } = {};
    if (input.titleZh !== undefined) data.titleZh = input.titleZh;
    if (input.titleEn !== undefined) data.titleEn = input.titleEn;
    if (input.contentZh !== undefined) data.contentZh = input.contentZh;
    if (input.contentEn !== undefined) data.contentEn = input.contentEn;
    if (input.isActive !== undefined) data.isActive = input.isActive;

    const updated = await this.prisma.orm.LegalDocument.where({ docType })
      .select(
        'docType',
        'titleZh',
        'titleEn',
        'contentZh',
        'contentEn',
        'isActive',
        'updatedAt',
      )
      .updateFirst(data);
    if (updated === null) return null;

    const entry: AuditLogEntry = {
      userId: actorUserId,
      action: 'admin.content.legal_document.update',
      resourceType: 'legal_document',
      resourceId: docType,
      metadata: {
        changedFields: Object.keys(input),
        before: {
          titleZh: before.titleZh,
          titleEn: before.titleEn,
          isActive: before.isActive,
          updatedAt: before.updatedAt.toISOString(),
        },
        after: {
          titleZh: updated.titleZh,
          titleEn: updated.titleEn,
          isActive: updated.isActive,
          updatedAt: updated.updatedAt.toISOString(),
        },
      },
    };
    await this.documents.invalidateDocumentCache(docType);
    await unwrapResult(this.auditLog.log(entry));
    return toAdminDocument(updated);
  }
}
