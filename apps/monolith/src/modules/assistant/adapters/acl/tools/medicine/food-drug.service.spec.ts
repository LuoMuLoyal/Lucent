import type { MedicineDetailView } from '../../../../../medicines/application/ports/knowledge-view.js';
import { AssistantToolFoodDrugService } from './food-drug.service.js';

class FakeDrugbank {
  items: Array<{
    id: string;
    source: 'drugbank';
    name: string;
    subtitle: string | null;
    summary: string | null;
    tags: string[];
    imageUrl: string | null;
    matchedBy: string[];
  }> = [];
  details = new Map<string, MedicineDetailView>();
  searches: string[] = [];

  search(criteria: { q: string; page: number; pageSize: number }) {
    this.searches.push(criteria.q);
    return Promise.resolve({
      items: this.items,
      pagination: {
        page: criteria.page,
        pageSize: criteria.pageSize,
        total: this.items.length,
        totalPages: 1,
      },
    });
  }

  getDetail(id: string) {
    return Promise.resolve(this.details.get(id) ?? null);
  }
}

function drugDetail(
  id: string,
  name: string,
  foodInteractions: string[] | null,
): MedicineDetailView {
  return {
    id,
    source: 'drugbank',
    name,
    subtitle: null,
    detail: {
      kind: 'drugbank',
      drugType: null,
      state: null,
      description: null,
      indication: null,
      mechanismOfAction: null,
      pharmacodynamics: null,
      toxicity: null,
      metabolism: null,
      absorption: null,
      halfLife: null,
      proteinBinding: null,
      routeOfElimination: null,
      volumeOfDistribution: null,
      clearance: null,
      groups: null,
      categories: null,
      atcCodes: null,
      synonyms: null,
      foodInteractions,
      drugInteractions: null,
      targets: null,
      externalIdentifiers: null,
      externalLinks: null,
      sequenceSummary: null,
      structure: null,
    },
  };
}

function build(): {
  service: AssistantToolFoodDrugService;
  bank: FakeDrugbank;
} {
  const bank = new FakeDrugbank();
  const service = new AssistantToolFoodDrugService(bank as never);
  return { service, bank };
}

describe('AssistantToolFoodDrugService', () => {
  it('returns food interaction notes for a resolved medicine name', async () => {
    const { service, bank } = build();
    bank.items = [
      {
        id: 'DB00682',
        source: 'drugbank',
        name: 'Warfarin',
        subtitle: null,
        summary: null,
        tags: [],
        imageUrl: null,
        matchedBy: ['name'],
      },
    ];
    bank.details.set(
      'DB00682',
      drugDetail('DB00682', 'Warfarin', ['Avoid alcohol']),
    );

    const result = await service.lookup({ medicine: 'warfarin' });

    expect(bank.searches).toEqual(['warfarin']);
    expect(result).toMatchObject({
      status: 'complete',
      drug: {
        drugbankId: 'DB00682',
        name: 'Warfarin',
        foodInteractions: ['Avoid alcohol'],
      },
      reason: null,
    });
  });

  it('accepts a direct drugbankId without searching', async () => {
    const { service, bank } = build();
    bank.details.set(
      'DB01050',
      drugDetail('DB01050', 'Ibuprofen', ['Take with food']),
    );

    const result = await service.lookup({ drugbankId: 'DB01050' });

    expect(bank.searches).toEqual([]);
    expect(result.drug?.foodInteractions).toEqual(['Take with food']);
  });

  it('returns candidates instead of guessing on ambiguous names', async () => {
    const { service, bank } = build();
    bank.items = [
      {
        id: 'DB14649',
        source: 'drugbank',
        name: 'Dexamethasone acetate',
        subtitle: null,
        summary: null,
        tags: [],
        imageUrl: null,
        matchedBy: ['name'],
      },
      {
        id: 'DB19168',
        source: 'drugbank',
        name: 'Dexamethasone palmitate',
        subtitle: null,
        summary: null,
        tags: [],
        imageUrl: null,
        matchedBy: ['name'],
      },
    ];

    const result = await service.lookup({ medicine: 'dexamethasone' });

    expect(result).toMatchObject({
      status: 'partial',
      drug: null,
      candidates: [
        { drugbankId: 'DB14649', name: 'Dexamethasone acetate' },
        { drugbankId: 'DB19168', name: 'Dexamethasone palmitate' },
      ],
    });
  });

  it('reports empty when the medicine name matches nothing', async () => {
    const { service } = build();
    const result = await service.lookup({ medicine: 'unknownium' });
    expect(result).toMatchObject({
      status: 'empty',
      drug: null,
      reason: 'No DrugBank entity matched "unknownium".',
    });
  });

  it('returns an empty interaction list with a safety note when none recorded', async () => {
    const { service, bank } = build();
    bank.details.set('DB00001', drugDetail('DB00001', 'Sample', null));

    const result = await service.lookup({ drugbankId: 'DB00001' });

    expect(result.status).toBe('complete');
    expect(result.drug?.foodInteractions).toEqual([]);
    expect(result.reason).toContain('not a guarantee');
  });

  it('reports empty when neither medicine nor drugbankId is supplied', async () => {
    const { service, bank } = build();
    const result = await service.lookup({});
    expect(result).toMatchObject({
      status: 'empty',
      reason: 'Pass "medicine" or "drugbankId".',
    });
    expect(bank.searches).toEqual([]);
  });
});
