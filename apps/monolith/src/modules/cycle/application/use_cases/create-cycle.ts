import { Injectable } from '@nestjs/common';
import {
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { parseDateOnly } from '../../../../common/index.js';
import { normalizeSymptoms, type CycleType } from '../../domain/cycle/cycle.js';
import { Cycles } from '../../domain/cycle/events.js';
import type { CycleView } from '../read_models/cycle.js';
import { toCycleView } from '../read_models/cycle.js';

export interface CreateCycleInput {
  date: string;
  type: CycleType;
  flow?: string | null | undefined;
  symptoms?: string[] | undefined;
  predicted?: boolean | undefined;
  uncertain?: boolean | undefined;
}

@Injectable()
export class CreateCycle {
  constructor(private readonly cycles: Cycles) {}

  execute(
    userId: string,
    input: CreateCycleInput,
  ): ResultAsync<CycleView, DomainFailure> {
    return fromPromise(
      this.cycles.create(userId, {
        date: parseDateOnly(input.date),
        type: input.type,
        flow: input.flow ?? null,
        symptoms: normalizeSymptoms(input.symptoms ?? []),
        predicted: input.predicted ?? false,
        uncertain: input.uncertain ?? false,
      }),
      (error) => mapUnknownToDependencyFailure(error, 'cycle create failed'),
    ).andThen((created) => okAsync(toCycleView(created)));
  }
}
