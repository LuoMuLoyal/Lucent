import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  buildLabTrends,
  LAB_DEFAULT_LIMIT,
  LAB_MAX_LIMIT,
} from '../../domain/labs/labs.js';
import type { LabTrendSeries } from '../../domain/labs/labs.js';
import { Labs } from '../../domain/labs/reports.js';
import { parseLabRange } from '../services/lab-input.js';
import { labInvalid } from '../services/domain-failures.js';

@Injectable()
export class ListLabTrends {
  constructor(private readonly labs: Labs) {}

  execute(
    userId: string,
    from?: string,
    to?: string,
    name?: string,
    limit?: number,
  ): ResultAsync<{ series: LabTrendSeries[]; total: number }, DomainFailure> {
    const value = limit ?? LAB_DEFAULT_LIMIT;
    if (!Number.isInteger(value) || value < 1 || value > LAB_MAX_LIMIT) {
      return errAsync(labInvalid());
    }
    const range = parseLabRange(from, to);
    if (!range.ok) return errAsync(labInvalid());
    return fromPromise(
      this.labs.listResultFacts({
        userId,
        ...range.range,
        ...(name == null ? {} : { name }),
      }),
      (error) => mapUnknownToDependencyFailure(error, 'lab trends failed'),
    ).map((facts) => buildLabTrends(facts, value));
  }
}
