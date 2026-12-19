import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { isValidPlanDay, PLAN_MAX_TAGS } from '../../domain/plan/plan.js';
import { Plans, type PlanWrite } from '../../domain/plan/plans.js';
import type { PlanView } from '../read_models/plan.js';
import { toPlanView } from '../read_models/plan.js';
import { planInvalid } from '../services/domain-failures.js';

export interface CreatePlanInput {
  title: string;
  goal?: string | null | undefined;
  subtitle?: string | null | undefined;
  calories: number;
  days: number;
  mealsPerDay: number;
  proteinG?: number | null | undefined;
  carbsG?: number | null | undefined;
  fatG?: number | null | undefined;
  tags?: string[] | null | undefined;
  difficulty?: string | null | undefined;
  active?: boolean | undefined;
  day?: number | undefined;
}

@Injectable()
export class CreatePlan {
  constructor(private readonly plans: Plans) {}

  execute(
    userId: string,
    input: CreatePlanInput,
  ): ResultAsync<PlanView, DomainFailure> {
    const day = input.day ?? 1;
    if (!isValidPlanDay(day, input.days)) return errAsync(planInvalid());
    const tags = input.tags ?? null;
    if (tags != null && tags.length > PLAN_MAX_TAGS) {
      return errAsync(planInvalid());
    }
    const write: PlanWrite = {
      title: input.title,
      goal: input.goal ?? null,
      subtitle: input.subtitle ?? null,
      calories: input.calories,
      days: input.days,
      mealsPerDay: input.mealsPerDay,
      proteinG: input.proteinG ?? null,
      carbsG: input.carbsG ?? null,
      fatG: input.fatG ?? null,
      tags,
      difficulty: input.difficulty ?? null,
      active: input.active ?? false,
      day,
    };
    return fromPromise(this.plans.create(userId, write), (error) =>
      mapUnknownToDependencyFailure(error, 'plan create failed'),
    ).map(toPlanView);
  }
}
