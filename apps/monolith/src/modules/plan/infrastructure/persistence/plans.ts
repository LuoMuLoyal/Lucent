import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { toInputJsonValue } from '../../../../common/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import { parsePlanTags } from '../../domain/plan/plan.js';
import {
  Plans,
  type PlanData,
  type PlanListQuery,
  type PlanListResult,
  type PlanPatch,
  type PlanWrite,
} from '../../domain/plan/plans.js';

interface PlanRow {
  id: string;
  userId: string;
  title: string;
  goal: string | null;
  subtitle: string | null;
  calories: number;
  days: number;
  mealsPerDay: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  tags: Prisma.JsonValue;
  difficulty: string | null;
  active: boolean;
  day: number;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class PrismaPlans extends Plans {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(query: PlanListQuery): Promise<PlanListResult> {
    const where: Prisma.PlanWhereInput = {
      userId: query.userId,
      ...(query.active === undefined ? {} : { active: query.active }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.plan.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: query.limit,
      }),
      this.prisma.plan.count({ where }),
    ]);
    return { items: rows.map(toPlanData), total };
  }

  async find(userId: string, id: string): Promise<PlanData | null> {
    const row = await this.prisma.plan.findFirst({ where: { id, userId } });
    return row == null ? null : toPlanData(row);
  }

  async create(userId: string, input: PlanWrite): Promise<PlanData> {
    return this.prisma.$transaction(async (tx) => {
      if (input.active) {
        await tx.plan.updateMany({
          where: { userId, active: true },
          data: { active: false },
        });
      }
      const row = await tx.plan.create({
        data: {
          userId,
          title: input.title,
          goal: input.goal,
          subtitle: input.subtitle,
          calories: input.calories,
          days: input.days,
          mealsPerDay: input.mealsPerDay,
          proteinG: input.proteinG,
          carbsG: input.carbsG,
          fatG: input.fatG,
          ...(input.tags == null ? {} : { tags: toInputJsonValue(input.tags) }),
          difficulty: input.difficulty,
          active: input.active,
          day: input.day,
        },
      });
      return toPlanData(row);
    });
  }

  async update(
    userId: string,
    id: string,
    patch: PlanPatch,
  ): Promise<PlanData | null> {
    return this.prisma.$transaction(async (tx) => {
      const data: Prisma.PlanUpdateManyMutationInput = {};
      if (patch.title !== undefined) data.title = patch.title;
      if (patch.goal !== undefined) data.goal = patch.goal;
      if (patch.subtitle !== undefined) data.subtitle = patch.subtitle;
      if (patch.calories !== undefined) data.calories = patch.calories;
      if (patch.days !== undefined) data.days = patch.days;
      if (patch.mealsPerDay !== undefined) data.mealsPerDay = patch.mealsPerDay;
      if (patch.proteinG !== undefined) data.proteinG = patch.proteinG;
      if (patch.carbsG !== undefined) data.carbsG = patch.carbsG;
      if (patch.fatG !== undefined) data.fatG = patch.fatG;
      if (patch.tags !== undefined) {
        data.tags =
          patch.tags == null ? Prisma.JsonNull : toInputJsonValue(patch.tags);
      }
      if (patch.difficulty !== undefined) data.difficulty = patch.difficulty;
      if (patch.active !== undefined) data.active = patch.active;
      if (patch.day !== undefined) data.day = patch.day;

      const { count } = await tx.plan.updateMany({
        where: { id, userId },
        data,
      });
      if (count === 0) return null;
      if (patch.active === true) {
        await tx.plan.updateMany({
          where: { userId, active: true, id: { not: id } },
          data: { active: false },
        });
      }
      const row = await tx.plan.findFirst({ where: { id, userId } });
      return row == null ? null : toPlanData(row);
    });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.plan.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }
}

function toPlanData(row: PlanRow): PlanData {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    goal: row.goal,
    subtitle: row.subtitle,
    calories: row.calories,
    days: row.days,
    mealsPerDay: row.mealsPerDay,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    tags: parsePlanTags(row.tags),
    difficulty: row.difficulty,
    active: row.active,
    day: row.day,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
