import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { LAB_DEFAULT_LIMIT, LAB_MAX_LIMIT } from '../../domain/labs/labs.js';
import { Labs } from '../../domain/labs/reports.js';
import type { LabSummaryView } from '../read_models/lab.js';
import { toLabSummaryView } from '../read_models/lab.js';
import { parseLabRange } from '../services/lab-input.js';
import { labInvalid } from '../services/domain-failures.js';

@Injectable()
export class ListLabs {
  constructor(private readonly labs: Labs) {}

  execute(
    userId: string,
    from?: string,
    to?: string,
    limit?: number,
  ): ResultAsync<{ items: LabSummaryView[]; total: number }, DomainFailure> {
    const value = limit ?? LAB_DEFAULT_LIMIT;
    if (!Number.isInteger(value) || value < 1 || value > LAB_MAX_LIMIT) {
      return errAsync(labInvalid());
    }
    const range = parseLabRange(from, to);
    if (!range.ok) return errAsync(labInvalid());
    return fromPromise(
      this.labs.list({ userId, ...range.range, limit: value }),
      (error) => mapUnknownToDependencyFailure(error, 'lab list failed'),
    ).map((result) => ({
      items: result.items.map(toLabSummaryView),
      total: result.total,
    }));
  }
}
