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
import { planNotFound } from '../services/domain-failures.js';

@Injectable()
export class DeletePlan {
  constructor(private readonly plans: Plans) {}

  execute(userId: string, id: string): ResultAsync<void, DomainFailure> {
    return fromPromise(this.plans.delete(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'plan delete failed'),
    ).andThen((deleted) =>
      deleted ? okAsync(undefined) : errAsync(planNotFound()),
    );
  }
}
