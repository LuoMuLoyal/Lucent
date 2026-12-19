import { Injectable } from '@nestjs/common';
import {
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Meds } from '../../domain/meds/med-store.js';
import { MedLookup } from '../services/med-lookup.js';

@Injectable()
export class DeleteTaper {
  constructor(
    private readonly lookup: MedLookup,
    private readonly meds: Meds,
  ) {}

  execute(userId: string, medId: string): ResultAsync<void, DomainFailure> {
    return this.lookup
      .requireMedicine(userId, medId)
      .andThen(() =>
        fromPromise(this.meds.deleteTaper(userId, medId), (error) =>
          mapUnknownToDependencyFailure(error, 'med taper delete failed'),
        ),
      )
      .map(() => undefined);
  }
}
