import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Cycles } from '../../domain/cycle/events.js';
import type { CycleView } from '../read_models/cycle.js';
import { toCycleView } from '../read_models/cycle.js';
import { cycleNotFound } from '../services/domain-failures.js';

@Injectable()
export class GetCycle {
  constructor(private readonly cycles: Cycles) {}

  execute(userId: string, id: string): ResultAsync<CycleView, DomainFailure> {
    return fromPromise(this.cycles.find(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'cycle read failed'),
    ).andThen((event) =>
      event == null ? errAsync(cycleNotFound()) : okAsync(toCycleView(event)),
    );
  }
}
