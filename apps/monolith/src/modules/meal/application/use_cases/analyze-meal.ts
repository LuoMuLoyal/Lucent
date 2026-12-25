import { Injectable, Logger } from '@nestjs/common';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { MealAnalysisJobs } from '../ports/meal-analysis-jobs.js';
import { MealAnalyses } from '../../domain/meal/meal-analyses.js';
import type { MealAnalysisResource } from './get-meal.js';

@Injectable()
export class AnalyzeMeal {
  private readonly logger = new Logger(AnalyzeMeal.name);

  constructor(
    private readonly analyses: MealAnalyses,
    private readonly jobs: MealAnalysisJobs,
  ) {}

  execute(
    userId: string,
    recordId: string,
  ): ResultAsync<MealAnalysisResource, DomainFailure> {
    return fromPromise(this.analyses.findCandidate(recordId), (error) => {
      throw error;
    }).andThen((existing) => {
      if (existing == null || existing.userId !== userId) {
        return errAsync(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
          }),
        );
      }
      if (existing.attachmentObjectKeys.length !== 1) {
        return errAsync(
          createDomainFailure({
            kind: 'conflict',
            code: 'RESOURCE_CONFLICT',
          }),
        );
      }

      return fromPromise(
        this.analyses.queueOwnedAnalysis(userId, recordId),
        (error) => {
          throw error;
        },
      ).andThen((candidate) => {
        if (candidate == null) {
          return errAsync(
            createDomainFailure({
              kind: 'not_found',
              code: 'RESOURCE_NOT_FOUND',
            }),
          );
        }

        return fromPromise(
          (async () => {
            try {
              await this.jobs.enqueue({
                userId,
                recordId: candidate.id,
                sourceRevision: candidate.sourceRevision,
              });
            } catch (error) {
              this.logger.warn(
                { recordId: candidate.id, error },
                'Failed to enqueue meal analysis job',
              );
            }
            return {
              recordId: candidate.id,
              analysis: candidate.analysis,
            };
          })(),
          (error) => {
            throw error;
          },
        ).andThen((resource) => okAsync(resource));
      });
    });
  }
}
