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
  normalizeTaperPhase,
  type TaperPhase,
} from '../../domain/meds/meds.js';
import { Meds } from '../../domain/meds/med-store.js';
import type { TaperView } from '../read_models/meds.js';
import { toTaperView } from '../read_models/meds.js';
import { MedLookup, medInvalid } from '../services/med-lookup.js';

export interface SaveTaperInput {
  startDate: string;
  phases: Array<{
    dose: number;
    unit: string;
    days?: number | null | undefined;
  }>;
}

@Injectable()
export class SaveTaper {
  constructor(
    private readonly lookup: MedLookup,
    private readonly meds: Meds,
  ) {}

  execute(
    userId: string,
    medId: string,
    input: SaveTaperInput,
  ): ResultAsync<TaperView, DomainFailure> {
    const startsOn = parseDateOnly(input.startDate);
    if (Number.isNaN(startsOn.getTime())) return errAsync(medInvalid());
    const phases: TaperPhase[] = [];
    for (const raw of input.phases) {
      const phase = normalizeTaperPhase(raw);
      if (phase == null) return errAsync(medInvalid());
      phases.push(phase);
    }
    if (phases.length === 0) return errAsync(medInvalid());
    return this.lookup
      .requireMedicine(userId, medId)
      .andThen(() =>
        fromPromise(
          this.meds.saveTaper(userId, medId, { startsOn, phases }),
          (error) =>
            mapUnknownToDependencyFailure(error, 'med taper save failed'),
        ).map(toTaperView),
      );
  }
}
