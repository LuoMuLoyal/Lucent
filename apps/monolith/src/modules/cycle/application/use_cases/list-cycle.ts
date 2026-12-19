import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { parseDateOnly } from '../../../../common/index.js';
import {
  CYCLE_DEFAULT_LIMIT,
  CYCLE_MAX_LIMIT,
  isValidCycleRange,
} from '../../domain/cycle/cycle.js';
import { Cycles } from '../../domain/cycle/events.js';
import type { CycleView } from '../read_models/cycle.js';
import { toCycleView } from '../read_models/cycle.js';
import { cycleInvalid } from '../services/domain-failures.js';

@Injectable()
export class ListCycle {
  constructor(private readonly cycles: Cycles) {}

  execute(
    userId: string,
    from: string,
    to: string,
    limit?: number,
  ): ResultAsync<{ items: CycleView[]; total: number }, DomainFailure> {
    const value = limit ?? CYCLE_DEFAULT_LIMIT;
    if (!Number.isInteger(value) || value < 1 || value > CYCLE_MAX_LIMIT) {
      return errAsync(cycleInvalid());
    }
    const fromDate = parseDateOnly(from);
    const toDate = parseDateOnly(to);
    if (!isValidCycleRange(fromDate, toDate)) return errAsync(cycleInvalid());
    return fromPromise(
      this.cycles.list({ userId, from: fromDate, to: toDate, limit: value }),
      (error) => mapUnknownToDependencyFailure(error, 'cycle list failed'),
    ).map((result) => ({
      items: result.items.map(toCycleView),
      total: result.total,
    }));
  }
}
