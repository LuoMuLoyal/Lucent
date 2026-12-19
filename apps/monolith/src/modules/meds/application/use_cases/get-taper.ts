import { Injectable } from '@nestjs/common';
import {
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Meds } from '../../domain/meds/med-store.js';
import type { TaperView } from '../read_models/meds.js';
import { toTaperView } from '../read_models/meds.js';
import { MedLookup } from '../services/med-lookup.js';

@Injectable()
export class GetTaper {
  constructor(
    private readonly lookup: MedLookup,
    private readonly meds: Meds,
  ) {}

  execute(
    userId: string,
    medId: string,
  ): ResultAsync<TaperView, DomainFailure> {
    return this.lookup
      .requireMedicine(userId, medId)
      .andThen((med) =>
        fromPromise(this.meds.findTaper(userId, medId), (error) =>
          mapUnknownToDependencyFailure(error, 'med taper read failed'),
        ).map((data) =>
          data == null
            ? { medId: med.id, startDate: null, phases: [] }
            : toTaperView(data),
        ),
      );
  }
}
