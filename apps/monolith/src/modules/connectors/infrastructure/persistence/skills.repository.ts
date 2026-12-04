import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import { ConnectorSlugConflict } from '../../domain/connector.js';
import {
  SkillRepository,
  type SkillPatch,
  type SkillRecord,
  type SkillWrite,
} from '../../domain/skill.js';

@Injectable()
export class PrismaSkills extends SkillRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(userId: string, limit: number): Promise<SkillRecord[]> {
    const rows = await this.prisma.userSkill.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map(toRecord);
  }

  async listEnabled(userId: string): Promise<SkillRecord[]> {
    const rows = await this.prisma.userSkill.findMany({
      where: { userId, enabled: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toRecord);
  }

  async findOwned(userId: string, id: string): Promise<SkillRecord | null> {
    const row = await this.prisma.userSkill.findFirst({
      where: { id, userId },
    });
    return row == null ? null : toRecord(row);
  }

  async findBySlug(userId: string, slug: string): Promise<SkillRecord | null> {
    const row = await this.prisma.userSkill.findUnique({
      where: { userId_slug: { userId, slug } },
    });
    return row == null ? null : toRecord(row);
  }

  async create(input: SkillWrite): Promise<SkillRecord> {
    try {
      const row = await this.prisma.userSkill.create({
        data: {
          userId: input.userId,
          slug: input.slug,
          name: input.name,
          description: input.description,
          body: input.body,
          allowedTools:
            input.allowedTools == null
              ? Prisma.DbNull
              : ([...input.allowedTools] as Prisma.InputJsonValue),
        },
      });
      return toRecord(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConnectorSlugConflict();
      }
      throw error;
    }
  }

  async update(
    userId: string,
    id: string,
    patch: SkillPatch,
  ): Promise<SkillRecord | null> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return null;
    const row = await this.prisma.userSkill.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined
          ? { description: patch.description }
          : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.allowedTools !== undefined
          ? {
              allowedTools:
                patch.allowedTools == null
                  ? Prisma.DbNull
                  : ([...patch.allowedTools] as Prisma.InputJsonValue),
            }
          : {}),
      },
    });
    return toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return false;
    await this.prisma.userSkill.delete({ where: { id } });
    return true;
  }
}

function toRecord(row: {
  id: string;
  userId: string;
  slug: string;
  name: string;
  description: string;
  body: string;
  allowedTools: Prisma.JsonValue | null;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}): SkillRecord {
  return {
    id: row.id,
    userId: row.userId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    body: row.body,
    allowedTools: asStringList(row.allowedTools),
    enabled: row.enabled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function asStringList(value: Prisma.JsonValue | null): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string');
}
