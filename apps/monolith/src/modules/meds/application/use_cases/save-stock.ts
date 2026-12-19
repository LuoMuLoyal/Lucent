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
import { Meds } from '../../domain/meds/med-store.js';
import type { StockView } from '../read_models/meds.js';
import { toStockView } from '../read_models/meds.js';
import { MedLookup, medInvalid } from '../services/med-lookup.js';

export interface SaveStockInput {
  stock: number;
  total?: number | null | undefined;
  refillAt?: string | null | undefined;
}

@Injectable()
export class SaveStock {
  constructor(
    private readonly lookup: MedLookup,
    private readonly meds: Meds,
  ) {}

  execute(
    userId: string,
    medId: string,
    input: SaveStockInput,
  ): ResultAsync<StockView, DomainFailure> {
    const total = input.total ?? null;
    if (total != null && input.stock > total) return errAsync(medInvalid());
    let refillAt: Date | null = null;
    if (input.refillAt != null) {
      refillAt = parseDateOnly(input.refillAt);
      if (Number.isNaN(refillAt.getTime())) return errAsync(medInvalid());
    }
    return this.lookup.requireMedicine(userId, medId).andThen((med) =>
      fromPromise(
        this.meds.saveStock(userId, medId, {
          stock: input.stock,
          total,
          refillAt,
        }),
        (error) =>
          mapUnknownToDependencyFailure(error, 'med stock save failed'),
      ).andThen((data) => okAsync(toStockView(med, data))),
    );
  }
}
