import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import type { ReportInsightFeedbackStore } from '../ports/insight-feedback.js';
import {
  recordInsightFeedbackSchema,
  RecordInsightFeedbackUseCase,
} from './record-insight-feedback.js';

describe('RecordInsightFeedbackUseCase', () => {
  const makeStore = (
    overrides: Partial<ReportInsightFeedbackStore> = {},
  ): ReportInsightFeedbackStore =>
    ({
      listFeedback: vi.fn().mockResolvedValue([]),
      recordFeedback: vi.fn().mockResolvedValue({
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'useful',
        updatedAt: new Date('2026-06-12T08:00:00.000Z'),
      }),
      ...overrides,
    }) as unknown as ReportInsightFeedbackStore;

  it('records feedback for a known finding', async () => {
    const store = makeStore();
    const useCase = new RecordInsightFeedbackUseCase(store);

    const result = await useCase.record('u1', {
      targetType: 'finding',
      targetId: 'hydration_low',
      feedback: 'useful',
    });

    expect(store.recordFeedback).toHaveBeenCalledWith(
      'u1',
      'finding',
      'hydration_low',
      'useful',
    );
    expect(result).toEqual({
      targetType: 'finding',
      targetId: 'hydration_low',
      feedback: 'useful',
      updatedAt: '2026-06-12T08:00:00.000Z',
    });
  });

  it('records feedback for a known pattern', async () => {
    const store = makeStore({
      recordFeedback: vi.fn().mockResolvedValue({
        targetType: 'pattern',
        targetId: 'sleep_trend',
        feedback: 'not_applicable',
        updatedAt: new Date('2026-06-12T09:00:00.000Z'),
      }),
    });
    const useCase = new RecordInsightFeedbackUseCase(store);

    const result = await useCase.record('u1', {
      targetType: 'pattern',
      targetId: 'sleep_trend',
      feedback: 'not_applicable',
    });

    expect(result.feedback).toBe('not_applicable');
    expect(result.updatedAt).toBe('2026-06-12T09:00:00.000Z');
  });

  it('rejects unknown insight ids without writing', async () => {
    const store = makeStore();
    const useCase = new RecordInsightFeedbackUseCase(store);

    await expect(
      useCase.record('u1', {
        targetType: 'finding',
        targetId: 'not_a_finding',
        feedback: 'useful',
      }),
    ).rejects.toBeInstanceOf(DomainFailureException);
    expect(store.recordFeedback).not.toHaveBeenCalled();
  });

  it('validates request body strictly', () => {
    expect(
      recordInsightFeedbackSchema.safeParse({
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'useful',
      }).success,
    ).toBe(true);
    expect(
      recordInsightFeedbackSchema.safeParse({
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'useful',
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      recordInsightFeedbackSchema.safeParse({
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'maybe',
      }).success,
    ).toBe(false);
  });
});
