import type { RecordRow } from '../../domain/record/record-row.js';
import { toRecordItem } from './record-item.js';

function mealRow(payload: unknown): RecordRow {
  return {
    id: 'rec-meal',
    userId: 'user-1',
    eventId: null,
    kind: 'meal',
    occurredAt: new Date('2026-06-04T00:00:00.000Z'),
    occurredTime: null,
    title: null,
    value: null,
    unit: null,
    note: null,
    payload,
    source: 'manual',
    mealAnalysisStatus: 'analyzed',
    mealAnalysisUpdatedAt: new Date('2026-06-04T08:10:00.000Z'),
    mealAnalysisFailureReason: null,
    mealHeadline: '均衡',
    mealCalorieMin: 500,
    mealCalorieMax: 700,
    mealCalorieBucket: 'medium',
    mealSourceRevision: 1,
    deletedAt: null,
    createdAt: new Date('2026-06-04T08:10:00.000Z'),
    updatedAt: new Date('2026-06-04T08:10:00.000Z'),
    attachments: [],
  };
}

const legacyAnalysis = {
  version: 2,
  analysisStatus: 'analyzed',
  analyzedAt: '2026-06-04T08:10:00.000Z',
  sourceRevision: 1,
  model: 'vision-model',
  promptVersion: 'meal-analysis.v2',
  locale: 'zh-CN',
  failureReason: null,
  calorieRange: { min: 500, max: 700, unit: 'kcal', bucket: 'medium' },
  dishes: [{ name: '米饭', source: 'model' }],
  items: [],
  facets: {},
};

describe('toRecordItem meal payload', () => {
  it('fills macros: null for legacy meal analyses on export reads', () => {
    const item = toRecordItem(mealRow({ mealAnalysis: legacyAnalysis }), {
      includeMealPayload: true,
    });

    expect(
      (item.payload?.['mealAnalysis'] as { macros?: unknown } | undefined)
        ?.macros,
    ).toBeNull();
  });

  it('returns dishes on detail reads and hides meal payload on list reads', () => {
    const withMacros = {
      ...legacyAnalysis,
      macros: { carbsG: 60, proteinG: 28, fatG: 18, fiberG: 4 },
    };
    const detail = toRecordItem(mealRow({ mealAnalysis: withMacros }), {
      includeMealDishes: true,
    });
    expect(detail.payload).toEqual({
      dishes: [{ name: '米饭', source: 'model' }],
    });

    const exported = toRecordItem(mealRow({ mealAnalysis: withMacros }), {
      includeMealPayload: true,
    });
    expect(
      (exported.payload?.['mealAnalysis'] as { macros?: unknown } | undefined)
        ?.macros,
    ).toEqual({ carbsG: 60, proteinG: 28, fatG: 18, fiberG: 4 });

    const listItem = toRecordItem(mealRow({ mealAnalysis: withMacros }));
    expect(listItem.payload).toBeNull();
  });
});
