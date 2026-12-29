import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import type { UserSkill } from '../../../../common/contracts/prisma.js';
import {
  SkillRepository,
  SkillSlugConflict,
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
    const rows = await this.prisma.orm.UserSkill.where({ userId })
      .orderBy((row) => row.createdAt.asc())
      .limit(limit)
      .all();
    return rows.map(toRecord);
  }

  async listEnabled(userId: string): Promise<SkillRecord[]> {
    const rows = await this.prisma.orm.UserSkill.where({
      userId,
      enabled: true,
    })
      .orderBy((row) => row.createdAt.asc())
      .all();
    return rows.map(toRecord);
  }

  async findOwned(userId: string, id: string): Promise<SkillRecord | null> {
    const row = await this.prisma.orm.UserSkill.where({ id, userId }).first();
    return row == null ? null : toRecord(row);
  }

  async findBySlug(userId: string, slug: string): Promise<SkillRecord | null> {
    const row = await this.prisma.orm.UserSkill.where({ userId, slug }).first();
    return row == null ? null : toRecord(row);
  }

  async create(input: SkillWrite): Promise<SkillRecord> {
    try {
      const row = await this.prisma.orm.UserSkill.create({
        userId: input.userId,
        slug: input.slug,
        name: input.name,
        description: input.description,
        body: input.body,
        allowedTools:
          input.allowedTools == null ? null : [...input.allowedTools],
      });
      return toRecord(row);
    } catch (error) {
      if (isUniqueConflict(error)) {
        throw new SkillSlugConflict();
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
    const data: {
      name?: string;
      description?: string;
      body?: string;
      enabled?: boolean;
      allowedTools?: string[] | null;
    } = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.body !== undefined) data.body = patch.body;
    if (patch.enabled !== undefined) data.enabled = patch.enabled;
    if (patch.allowedTools !== undefined) {
      data.allowedTools =
        patch.allowedTools == null ? null : [...patch.allowedTools];
    }
    const row = await this.prisma.orm.UserSkill.where({
      id,
      userId,
    }).updateFirst(data);
    return row == null ? null : toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.UserSkill.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }
}

function isUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return code === '23505' || sqlState === '23505';
}

function toRecord(row: UserSkill): SkillRecord {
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

function asStringList(value: UserSkill['allowedTools']): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string');
}
