import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { MealAnalyses } from '../../domain/meal/meal-analyses.js';
import type { MealAnalysisPayload } from '../../domain/meal/meal-analysis.js';

export interface MealAnalysisResource {
  recordId: string;
  analysis: MealAnalysisPayload | null;
}

@Injectable()
export class GetMeal {
  constructor(private readonly analyses: MealAnalyses) {}

  execute(
    userId: string,
    recordId: string,
  ): ResultAsync<MealAnalysisResource, DomainFailure> {
    return fromPromise(this.analyses.findCandidate(recordId), (error) => {
      throw error;
    }).andThen((candidate) => {
      if (candidate == null || candidate.userId !== userId) {
        return errAsync(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
          }),
        );
      }
      return okAsync({
        recordId: candidate.id,
        analysis: candidate.analysis,
      });
    });
  }
}
