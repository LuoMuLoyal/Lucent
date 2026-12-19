import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Plans } from '../../domain/plan/plans.js';
import type { PlanView } from '../read_models/plan.js';
import { toPlanView } from '../read_models/plan.js';
import { planNotFound } from '../services/domain-failures.js';

@Injectable()
export class GetPlan {
  constructor(private readonly plans: Plans) {}

  execute(userId: string, id: string): ResultAsync<PlanView, DomainFailure> {
    return fromPromise(this.plans.find(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'plan read failed'),
    ).andThen((plan) =>
      plan == null ? errAsync(planNotFound()) : okAsync(toPlanView(plan)),
    );
  }
}
