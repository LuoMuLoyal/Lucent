import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import type { MedicineSafetyTip } from '../../../../common/contracts/prisma.js';
import { MedicinesCacheService } from '../cache/store.js';
import {
  type MedicineSafetyTipAdminInput,
  type MedicineSafetyTipAdminPatch,
  type MedicineSafetyTipAdminRow,
  type MedicineSafetyTipEditableRow,
  type MedicineSafetyTipRepositoryPort,
  type MedicineSafetyTipsSourcePort,
  type MedicineSafetyTipRow,
} from '../../application/ports/safety-tips.js';

const SAFETY_TIP_ADMIN_SELECT = [
  'id',
  'contentZh',
  'contentEn',
  'category',
  'sortOrder',
  'isActive',
  'updatedAt',
] as const;

const SAFETY_TIP_EDITABLE_SELECT = [
  'id',
  'contentZh',
  'contentEn',
  'category',
  'sortOrder',
  'isActive',
] as const;

/**
 * The administration response schema types `updatedAt` as an ISO string, and
 * the serializer rejects a raw `Date` — so contract rows are converted here
 * rather than at the controller. The converted shape is also what goes into
 * audit metadata: a JSON column rejects a `Date`.
 */
function toAdminSafetyTip(
  row: Pick<MedicineSafetyTip, (typeof SAFETY_TIP_ADMIN_SELECT)[number]>,
): MedicineSafetyTipAdminRow {
  return { ...row, updatedAt: row.updatedAt.toISOString() };
}

/** Public read source for active safety tips, wrapped in the shared cache key. */
@Injectable()
export class MedicineSafetyTipsStore implements MedicineSafetyTipsSourcePort {
  constructor(
    private readonly cacheStore: MedicinesCacheService,
    private readonly prisma: PrismaService,
  ) {}

  async listActiveCached(): Promise<MedicineSafetyTipRow[]> {
    return this.cacheStore.getOrSetSafetyTips(async () => {
      const rows = await this.prisma.orm.MedicineSafetyTip.where({
        isActive: true,
      }).all();
      return rows.map((row) => ({
        id: row.id,
        contentZh: row.contentZh,
        contentEn: row.contentEn,
        category: row.category,
      }));
    });
  }
}

@Injectable()
export class MedicineSafetyTipsRepository implements MedicineSafetyTipRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async listAll(): Promise<MedicineSafetyTipAdminRow[]> {
    const rows = await this.prisma.orm.MedicineSafetyTip.select(
      ...SAFETY_TIP_ADMIN_SELECT,
    )
      .orderBy([(tip) => tip.sortOrder.asc(), (tip) => tip.id.asc()])
      .all();
    return rows.map(toAdminSafetyTip);
  }

  async create(
    input: MedicineSafetyTipAdminInput,
  ): Promise<MedicineSafetyTipAdminRow> {
    const created = await this.prisma.orm.MedicineSafetyTip.select(
      ...SAFETY_TIP_ADMIN_SELECT,
    ).create(input);
    return toAdminSafetyTip(created);
  }

  async update(
    id: string,
    patch: MedicineSafetyTipAdminPatch,
  ): Promise<MedicineSafetyTipAdminRow | null> {
    const data = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    );
    const updated = await this.prisma.orm.MedicineSafetyTip.where({ id })
      .select(...SAFETY_TIP_ADMIN_SELECT)
      .updateFirst(data);
    return updated == null ? null : toAdminSafetyTip(updated);
  }

  async findEditable(id: string): Promise<MedicineSafetyTipEditableRow | null> {
    return this.prisma.orm.MedicineSafetyTip.where({ id })
      .select(...SAFETY_TIP_EDITABLE_SELECT)
      .first();
  }

  async remove(id: string): Promise<void> {
    await this.prisma.orm.MedicineSafetyTip.where({ id }).deleteAndCount();
  }
}
