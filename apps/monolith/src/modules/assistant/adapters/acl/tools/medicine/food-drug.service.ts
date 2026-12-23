import { Injectable } from '@nestjs/common';

import { DrugbankMedicinesService } from '../../../../../medicines/index.js';
import { readString } from './lookup-payload.js';

const RESOLVE_LIMIT = 5;

export type FoodDrugLookupResult = {
  readonly query: {
    readonly medicine: string | null;
    readonly drugbankId: string | null;
  };
  readonly status: 'complete' | 'partial' | 'empty';
  readonly drug: {
    readonly drugbankId: string;
    readonly name: string;
    readonly foodInteractions: readonly string[];
  } | null;
  readonly candidates: readonly {
    readonly drugbankId: string;
    readonly name: string;
  }[];
  readonly reason: string | null;
};

/**
 * Handler for the official `plugin_food_drug_interactions` tool.
 *
 * Resolves one medicine by DrugBank ID or exact/unique name and returns its
 * recorded food-interaction notes. Ambiguous names stay partial instead of
 * guessing which drug the user meant.
 */
@Injectable()
export class AssistantToolFoodDrugService {
  constructor(
    private readonly drugbankMedicinesService: DrugbankMedicinesService,
  ) {}

  async lookup(args: Record<string, unknown>): Promise<FoodDrugLookupResult> {
    const drugbankId = readString(args['drugbankId']);
    const medicine = readString(args['medicine']) ?? readString(args['query']);
    const query = { medicine, drugbankId };

    if (drugbankId != null) {
      return this.byId(drugbankId, query);
    }
    if (medicine == null) {
      return this.empty(query, 'Pass "medicine" or "drugbankId".');
    }

    const search = await this.drugbankMedicinesService.search({
      q: medicine,
      page: 1,
      pageSize: RESOLVE_LIMIT,
    });
    if (search.items.length === 0) {
      return this.empty(query, `No DrugBank entity matched "${medicine}".`);
    }

    const lowered = medicine.toLowerCase();
    const exact = search.items.find(
      (item) =>
        item.id.toLowerCase() === lowered ||
        item.name.toLowerCase() === lowered,
    );
    if (exact != null) {
      return this.byId(exact.id, query);
    }
    if (search.items.length > 1) {
      return {
        query,
        status: 'partial',
        drug: null,
        candidates: search.items.map((item) => ({
          drugbankId: item.id,
          name: item.name,
        })),
        reason: `Multiple DrugBank entities matched "${medicine}"; pass drugbankId or the exact name.`,
      };
    }

    const single = search.items[0];
    if (single == null) {
      return this.empty(
        query,
        `No DrugBank entity resolved for "${medicine}".`,
      );
    }
    return this.byId(single.id, query);
  }

  private async byId(
    drugbankId: string,
    query: FoodDrugLookupResult['query'],
  ): Promise<FoodDrugLookupResult> {
    const detail = await this.drugbankMedicinesService.getDetail(drugbankId);
    if (detail == null || detail.detail.kind !== 'drugbank') {
      return this.empty(
        query,
        `No DrugBank detail was found for "${drugbankId}".`,
      );
    }

    const foodInteractions = detail.detail.foodInteractions ?? [];
    return {
      query,
      status: 'complete',
      drug: {
        drugbankId: detail.id,
        name: detail.name,
        foodInteractions,
      },
      candidates: [],
      reason:
        foodInteractions.length === 0
          ? 'DrugBank records no food-interaction notes for this medicine; that is not a guarantee it is safe with food or alcohol.'
          : null,
    };
  }

  private empty(
    query: FoodDrugLookupResult['query'],
    reason: string,
  ): FoodDrugLookupResult {
    return {
      query,
      status: 'empty',
      drug: null,
      candidates: [],
      reason,
    };
  }
}
