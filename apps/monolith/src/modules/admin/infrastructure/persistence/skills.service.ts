import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import { SkillsService } from '../../../connectors/index.js';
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
    const where = this.buildWhere(query);
    const [rows, total] = await Promise.all([
      this.prisma.userSkill.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: { user: { select: { email: true } } },
      }),
      this.prisma.userSkill.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.toSummary(row)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async get(id: string): Promise<AdminSkillSummaryDto | null> {
    const row = await this.prisma.userSkill.findUnique({
      where: { id },
      include: { user: { select: { email: true } } },
    });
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
    const row = await this.prisma.userSkill.findUnique({
      where: { id },
      select: { userId: true, slug: true },
    });
    if (row == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Skill not found',
      });
    }
    return row;
  }

  private buildWhere(
    query: AdminSkillListQueryDto,
  ): Prisma.UserSkillWhereInput {
    return {
      ...(query.userId === undefined ? {} : { userId: query.userId }),
      ...(query.enabled === undefined ? {} : { enabled: query.enabled }),
      ...(query.q === undefined
        ? {}
        : {
            OR: [
              { slug: { contains: query.q, mode: 'insensitive' } },
              { name: { contains: query.q, mode: 'insensitive' } },
              { description: { contains: query.q, mode: 'insensitive' } },
              { user: { email: { contains: query.q, mode: 'insensitive' } } },
            ],
          }),
    };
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
