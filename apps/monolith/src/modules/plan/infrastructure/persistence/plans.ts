import { Injectable } from '@nestjs/common';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../../prisma/index.js';
import type { Plan } from '../../../../common/contracts/prisma.js';
import { parsePlanTags } from '../../domain/plan/plan.js';
import {
  Plans,
  type PlanData,
  type PlanListQuery,
  type PlanListResult,
  type PlanPatch,
  type PlanWrite,
} from '../../domain/plan/plans.js';

@Injectable()
export class PrismaPlans extends Plans {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(query: PlanListQuery): Promise<PlanListResult> {
    const plans = this.prisma.orm.Plan.where({ userId: query.userId }).with(
      optionalFilters({ active: query.active }),
    );
    const [rows, counted] = await Promise.all([
      plans
        .orderBy([(row) => row.createdAt.desc(), (row) => row.id.asc()])
        .limit(query.limit)
        .all(),
      plans.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return { items: rows.map(toPlanData), total: counted.n };
  }

  async find(userId: string, id: string): Promise<PlanData | null> {
    const row = await this.prisma.orm.Plan.where({ id, userId }).first();
    return row == null ? null : toPlanData(row);
  }

  async create(userId: string, input: PlanWrite): Promise<PlanData> {
    return this.prisma.db.transaction(async (tx) => {
      if (input.active) {
        await tx.orm.public.Plan.where({ userId, active: true }).updateAndCount(
          {
            active: false,
          },
        );
      }
      const row = await tx.orm.public.Plan.create({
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
        ...(input.tags == null ? {} : { tags: input.tags }),
        difficulty: input.difficulty,
        active: input.active,
        day: input.day,
      });
      return toPlanData(row);
    });
  }

  async update(
    userId: string,
    id: string,
    patch: PlanPatch,
  ): Promise<PlanData | null> {
    return this.prisma.db.transaction(async (tx) => {
      const data: {
        title?: string;
        goal?: string | null;
        subtitle?: string | null;
        calories?: number;
        days?: number;
        mealsPerDay?: number;
        proteinG?: number | null;
        carbsG?: number | null;
        fatG?: number | null;
        tags?: string[] | null;
        difficulty?: string | null;
        active?: boolean;
        day?: number;
      } = {};
      if (patch.title !== undefined) data.title = patch.title;
      if (patch.goal !== undefined) data.goal = patch.goal;
      if (patch.subtitle !== undefined) data.subtitle = patch.subtitle;
      if (patch.calories !== undefined) data.calories = patch.calories;
      if (patch.days !== undefined) data.days = patch.days;
      if (patch.mealsPerDay !== undefined) data.mealsPerDay = patch.mealsPerDay;
      if (patch.proteinG !== undefined) data.proteinG = patch.proteinG;
      if (patch.carbsG !== undefined) data.carbsG = patch.carbsG;
      if (patch.fatG !== undefined) data.fatG = patch.fatG;
      if (patch.tags !== undefined) data.tags = patch.tags;
      if (patch.difficulty !== undefined) data.difficulty = patch.difficulty;
      if (patch.active !== undefined) data.active = patch.active;
      if (patch.day !== undefined) data.day = patch.day;

      const updated = await tx.orm.public.Plan.where({
        id,
        userId,
      }).updateAndCount(data);
      if (updated === 0) return null;
      if (patch.active === true) {
        await tx.orm.public.Plan.where({ userId, active: true })
          .where((row) => row.id.neq(id))
          .updateAndCount({ active: false });
      }
      const row = await tx.orm.public.Plan.where({ id, userId }).first();
      return row == null ? null : toPlanData(row);
    });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.Plan.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }
}

function toPlanData(row: Plan): PlanData {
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
