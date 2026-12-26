import { Injectable, NotFoundException } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../../prisma/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import { SkillsService } from '../../../skills/index.js';
import type {
  AdminSkillListQueryDto,
  AdminSkillListResponseDto,
  AdminSkillPatchDto,
  AdminSkillSummaryDto,
} from '../../adapters/http/dto/skills.js';

type SkillListRow = {
  id: string;
  userId: string;
  slug: string;
  name: string;
  description: string;
  body: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  user: { email: string | null } | null;
};

@Injectable()
export class AdminSkillsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly skills: SkillsService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(query: AdminSkillListQueryDto): Promise<AdminSkillListResponseDto> {
    const filtered = this.filtered(query);
    const [rows, counted] = await Promise.all([
      filtered
        .include('user', (user) => user.select('email'))
        .orderBy((row) => row.updatedAt.desc())
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      filtered.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return {
      items: rows.map((row) => this.toSummary(row)),
      total: counted.n,
      page: query.page,
      limit: query.limit,
    };
  }

  async get(id: string): Promise<AdminSkillSummaryDto | null> {
    const row = await this.prisma.orm.UserSkill.where({ id })
      .include('user', (user) => user.select('email'))
      .first();
    return row == null ? null : this.toSummary(row);
  }

  async patch(
    actorUserId: string,
    id: string,
    patch: AdminSkillPatchDto,
  ): Promise<AdminSkillSummaryDto> {
    const owned = await this.requireOwned(id);
    await unwrapResult(
      this.skills.update(owned.userId, id, {
        ...(patch.enabled === undefined ? {} : { enabled: patch.enabled }),
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.description === undefined
          ? {}
          : { description: patch.description }),
      }),
    );
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.skills.update',
        resourceType: 'user_skill',
        resourceId: id,
        metadata: {
          targetUserId: owned.userId,
          fields: Object.keys(patch),
        },
      }),
    );
    const summary = await this.get(id);
    if (summary == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Skill not found',
      });
    }
    return summary;
  }

  async remove(actorUserId: string, id: string): Promise<boolean> {
    const owned = await this.requireOwned(id);
    await unwrapResult(this.skills.remove(owned.userId, id));
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.skills.delete',
        resourceType: 'user_skill',
        resourceId: id,
        metadata: { targetUserId: owned.userId, slug: owned.slug },
      }),
    );
    return true;
  }

  private async requireOwned(
    id: string,
  ): Promise<{ userId: string; slug: string }> {
    const row = await this.prisma.orm.UserSkill.where({ id })
      .select('userId', 'slug')
      .first();
    if (row == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Skill not found',
      });
    }
    return row;
  }

  private filtered(query: AdminSkillListQueryDto) {
    let collection = this.prisma.orm.UserSkill;
    if (query.userId !== undefined) {
      collection = collection.where({ userId: query.userId });
    }
    if (query.enabled !== undefined) {
      collection = collection.where({ enabled: query.enabled });
    }
    if (query.q !== undefined) {
      const pattern = `%${query.q}%`;
      collection = collection.where((row) =>
        or(
          row.slug.ilike(pattern),
          row.name.ilike(pattern),
          row.description.ilike(pattern),
          row.user.some((user) => user.email.ilike(pattern)),
        ),
      );
    }
    return collection;
  }

  private toSummary(row: SkillListRow): AdminSkillSummaryDto {
    return {
      id: row.id,
      userId: row.userId,
      userEmail: row.user?.email ?? null,
      slug: row.slug,
      name: row.name,
      description: row.description,
      bodyChars: row.body.length,
      enabled: row.enabled,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
