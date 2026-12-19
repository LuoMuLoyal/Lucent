import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { isValidPlanDay } from '../../domain/plan/plan.js';
import { Plans, type PlanPatch } from '../../domain/plan/plans.js';
import type { PlanView } from '../read_models/plan.js';
import { toPlanView } from '../read_models/plan.js';
import { planInvalid, planNotFound } from '../services/domain-failures.js';

@Injectable()
export class UpdatePlan {
  constructor(private readonly plans: Plans) {}

  execute(
    userId: string,
    id: string,
    patch: PlanPatch,
  ): ResultAsync<PlanView, DomainFailure> {
    return fromPromise(this.plans.find(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'plan read failed'),
    ).andThen((existing) => {
      if (existing == null) return errAsync(planNotFound());
      const days = patch.days ?? existing.days;
      const day = patch.day ?? existing.day;
      if (!isValidPlanDay(day, days)) return errAsync(planInvalid());
      return fromPromise(this.plans.update(userId, id, patch), (error) =>
        mapUnknownToDependencyFailure(error, 'plan update failed'),
      ).andThen((updated) =>
        updated == null
          ? errAsync(planNotFound())
          : okAsync(toPlanView(updated)),
      );
    });
  }
}
