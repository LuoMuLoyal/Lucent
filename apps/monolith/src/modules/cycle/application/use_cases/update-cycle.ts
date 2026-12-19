import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { parseDateOnly } from '../../../../common/index.js';
import { normalizeSymptoms, type CycleType } from '../../domain/cycle/cycle.js';
import { Cycles, type CyclePatch } from '../../domain/cycle/events.js';
import type { CycleView } from '../read_models/cycle.js';
import { toCycleView } from '../read_models/cycle.js';
import { cycleNotFound } from '../services/domain-failures.js';

export interface UpdateCycleInput {
  date?: string | undefined;
  type?: CycleType | undefined;
  flow?: string | null | undefined;
  symptoms?: string[] | undefined;
  predicted?: boolean | undefined;
  uncertain?: boolean | undefined;
}

@Injectable()
export class UpdateCycle {
  constructor(private readonly cycles: Cycles) {}

  execute(
    userId: string,
    id: string,
    input: UpdateCycleInput,
  ): ResultAsync<CycleView, DomainFailure> {
    const patch: CyclePatch = {};
    if (input.date !== undefined) patch.date = parseDateOnly(input.date);
    if (input.type !== undefined) patch.type = input.type;
    if (input.flow !== undefined) patch.flow = input.flow;
    if (input.symptoms !== undefined) {
      patch.symptoms = normalizeSymptoms(input.symptoms);
    }
    if (input.predicted !== undefined) patch.predicted = input.predicted;
    if (input.uncertain !== undefined) patch.uncertain = input.uncertain;
    return fromPromise(this.cycles.update(userId, id, patch), (error) =>
      mapUnknownToDependencyFailure(error, 'cycle update failed'),
    ).andThen((updated) =>
      updated == null
        ? errAsync(cycleNotFound())
        : okAsync(toCycleView(updated)),
    );
  }
}
