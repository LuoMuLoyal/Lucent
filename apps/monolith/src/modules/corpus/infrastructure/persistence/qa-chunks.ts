import { Injectable } from '@nestjs/common';
import { or, optionalFilters } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../../prisma/index.js';
import type { MedicalQaChunk } from '../../../../common/contracts/prisma.js';
import {
  type QaChunkAdminListQuery,
  type QaChunkAdminPatch,
  type QaChunkAdminRow,
  type QaChunkRepositoryPort,
} from '../../application/ports/qa-chunks.js';

const QA_CHUNK_ADMIN_SELECT = [
  'id',
  'qaId',
  'question',
  'answer',
  'safetyLabel',
  'updatedAt',
] as const;

const QA_CHUNK_ADMIN_BEFORE_SELECT = [
  'id',
  'qaId',
  'question',
  'answer',
  'safetyLabel',
] as const;

function toAdminQaChunk(
  row: Pick<MedicalQaChunk, (typeof QA_CHUNK_ADMIN_SELECT)[number]>,
): QaChunkAdminRow {
  return { ...row, updatedAt: row.updatedAt.toISOString() };
}

/**
 * Prisma-backed implementation of the QA-corpus admin port
 * (`application/ports/qa-chunks.ts`).
 *
 * Only the editorial surface lives here: listing with filters and updating the
 * editable columns. The corpus itself is loaded by the import script, and
 * retrieval reads it through the LightRAG index, not through this repository.
 */
@Injectable()
export class AssistantQaChunksRepository implements QaChunkRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: QaChunkAdminListQuery): Promise<{
    items: QaChunkAdminRow[];
    total: number;
  }> {
    const { safetyLabel, q } = query;
    const filtered = this.prisma.orm.MedicalQaChunk.with(
      optionalFilters({ safetyLabel }),
    ).with(
      (chunks) =>
        q !== undefined &&
        chunks.where((chunk) =>
          or(
            chunk.qaId.ilike(`%${q}%`),
            chunk.question.ilike(`%${q}%`),
            chunk.answer.ilike(`%${q}%`),
          ),
        ),
    );
    const [rows, counted] = await Promise.all([
      filtered
        .select(...QA_CHUNK_ADMIN_SELECT)
        .orderBy((chunk) => chunk.qaId.asc())
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      filtered.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return {
      items: rows.map(toAdminQaChunk),
      total: counted.n,
    };
  }

  async findEditable(id: string) {
    return this.prisma.orm.MedicalQaChunk.where({ id })
      .select(...QA_CHUNK_ADMIN_BEFORE_SELECT)
      .first();
  }

  async update(
    id: string,
    patch: QaChunkAdminPatch,
  ): Promise<QaChunkAdminRow | null> {
    const updated = await this.prisma.orm.MedicalQaChunk.where({ id })
      .select(...QA_CHUNK_ADMIN_SELECT)
      .updateFirst({
        ...(patch.question !== undefined ? { question: patch.question } : {}),
        ...(patch.answer !== undefined ? { answer: patch.answer } : {}),
        ...(patch.safetyLabel !== undefined
          ? { safetyLabel: patch.safetyLabel }
          : {}),
      });
    return updated == null ? null : toAdminQaChunk(updated);
  }
}
