import { Injectable } from '@nestjs/common';
import {
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Meds } from '../../domain/meds/med-store.js';
import type { StockView } from '../read_models/meds.js';
import { toStockView } from '../read_models/meds.js';
import { MedLookup } from '../services/med-lookup.js';

@Injectable()
export class ListStock {
  constructor(
    private readonly lookup: MedLookup,
    private readonly meds: Meds,
  ) {}

  execute(userId: string): ResultAsync<{ items: StockView[] }, DomainFailure> {
    return this.lookup.listCurrent(userId).andThen((meds) =>
      fromPromise(this.meds.listStock(userId), (error) =>
        mapUnknownToDependencyFailure(error, 'med stock list failed'),
      ).map((rows) => {
        const byMed = new Map(rows.map((row) => [row.medId, row]));
        return {
          items: meds.map((med) => toStockView(med, byMed.get(med.id))),
        };
      }),
    );
  }
}
