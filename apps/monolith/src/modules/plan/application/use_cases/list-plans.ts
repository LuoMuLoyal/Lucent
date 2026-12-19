import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { PLAN_DEFAULT_LIMIT, PLAN_MAX_LIMIT } from '../../domain/plan/plan.js';
import { Plans } from '../../domain/plan/plans.js';
import type { PlanView } from '../read_models/plan.js';
import { toPlanView } from '../read_models/plan.js';
import { planInvalid } from '../services/domain-failures.js';

export interface PlanListResult {
  items: PlanView[];
  total: number;
}

@Injectable()
export class ListPlans {
  constructor(private readonly plans: Plans) {}

  execute(
    userId: string,
    active?: boolean,
    limit?: number,
  ): ResultAsync<PlanListResult, DomainFailure> {
    const value = limit ?? PLAN_DEFAULT_LIMIT;
    if (!Number.isInteger(value) || value < 1 || value > PLAN_MAX_LIMIT) {
      return errAsync(planInvalid());
    }
    return fromPromise(
      this.plans.list({
        userId,
        ...(active === undefined ? {} : { active }),
        limit: value,
      }),
      (error) => mapUnknownToDependencyFailure(error, 'plan list failed'),
    ).map((result) => ({
      items: result.items.map(toPlanView),
      total: result.total,
    }));
  }
}
