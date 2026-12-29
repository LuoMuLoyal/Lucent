import { EscalationService } from './escalation.js';
import { okAsync } from '../../../../common/result/index.js';
import {
  SuggestionType,
  TriggerType,
  SuggestionConfidence,
} from '../../domain/suggestion/suggestion.types.js';
import type { SuggestionCandidate } from '../../domain/suggestion/suggestion-candidate.js';

function buildCandidate(
  overrides: Partial<SuggestionCandidate> = {},
): SuggestionCandidate {
  return {
    candidateId: 'cand-1',
    ruleId: 'missed_dose_pending',
    ruleVersion: '1.0.0',
    type: SuggestionType.COMPLIANCE,
    triggerType: TriggerType.EVENT,
    evidence: [],
    primaryAction: {
      actionId: 'go',
      label: 'Go',
      route: '/medicine',
      authRequired: true,
    },
    priorityScore: 800,
    confidence: SuggestionConfidence.HIGH,
    isNotificationEligible: true,
    copyGeneration: {
      templateKey: 'test.template',
      params: {},
    },
    ...overrides,
  };
}

function buildCopy(
  overrides: Partial<{ title: string; reason: string; boundary: string }> = {},
): { title: string; reason: string; boundary: string } {
  return {
    title: 'Test suggestion',
    reason: 'Test reason',
    boundary: 'Test boundary',
    ...overrides,
  };
}

function suggestionClaim(updateAndCount: vi.Mock) {
  const suggestions = {
    where: vi.fn(),
    updateAndCount,
  };
  suggestions.where.mockReturnValue(suggestions);
  return { orm: { UserSuggestion: suggestions } };
}

describe('EscalationService', () => {
  let service: EscalationService;
  let createOrReplaceScopedMock: vi.Mock;
  let updateAndCountMock: vi.Mock;
  let suggestionWhereMock: vi.Mock;

  beforeEach(() => {
    createOrReplaceScopedMock = vi.fn().mockReturnValue(okAsync({} as never));
    updateAndCountMock = vi.fn().mockResolvedValue(1);

    const notificationsMock = {
      createOrReplaceScoped: createOrReplaceScopedMock,
    };

    const pushDeliveryMock = {
      sendToUser: vi.fn().mockResolvedValue(undefined),
    };

    const prismaMock = suggestionClaim(updateAndCountMock);
    suggestionWhereMock = prismaMock.orm.UserSuggestion.where;

    const notificationSettingsMock = {
      isRuleEnabled: vi.fn().mockResolvedValue(true),
    };

    service = new EscalationService(
      notificationsMock as never,
      pushDeliveryMock as never,
      prismaMock as never,
      notificationSettingsMock as never,
    );
  });

  it('should escalate an eligible candidate', async () => {
    const candidate = buildCandidate();
    const copy = buildCopy();
    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      copy,
    );

    expect(result).toBe(true);
    expect(createOrReplaceScopedMock).toHaveBeenCalledTimes(1);

    const callArgs = createOrReplaceScopedMock.mock.calls[0]!;
    expect(callArgs[0]).toBe('user-1');
    expect(callArgs[1].type).toBe('ai_proactive_suggestion');
    expect(callArgs[1].title).toBe('Test suggestion');
    expect(callArgs[2].source).toBe('today_suggestion_compliance');
    expect(callArgs[2].date).toBe('2026-07-09');

    expect(suggestionWhereMock).toHaveBeenCalledWith({
      id: 'sug-1',
      notificationSentAt: null,
    });
    expect(updateAndCountMock).toHaveBeenCalledWith({
      notificationSentAt: expect.any(Date),
    });
  });

  it('should not escalate if isNotificationEligible is false', async () => {
    const candidate = buildCandidate({ isNotificationEligible: false });

    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should not escalate if triggerType is TIMER', async () => {
    const candidate = buildCandidate({ triggerType: TriggerType.TIMER });

    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should not escalate if confidence is MEDIUM', async () => {
    const candidate = buildCandidate({
      confidence: SuggestionConfidence.MEDIUM,
    });

    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should not escalate if confidence is LOW', async () => {
    const candidate = buildCandidate({
      confidence: SuggestionConfidence.LOW,
    });

    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should escalate when priorityScore is exactly 700 (boundary)', async () => {
    const candidate = buildCandidate({ priorityScore: 700 });
    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(true);
    expect(createOrReplaceScopedMock).toHaveBeenCalledTimes(1);
  });

  it('should not escalate if suggestion does not exist in DB (updateAndCount returns 0)', async () => {
    updateAndCountMock.mockResolvedValue(0);

    const candidate = buildCandidate();
    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should not escalate if notification was already sent (updateAndCount returns 0)', async () => {
    updateAndCountMock.mockResolvedValue(0);

    const candidate = buildCandidate();
    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should not escalate if priorityScore is below 700', async () => {
    const candidate = buildCandidate({ priorityScore: 650 });

    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should return false on notification creation error but keep suggestion marked as notified', async () => {
    createOrReplaceScopedMock.mockImplementation(() => {
      throw new Error('DB error');
    });

    const candidate = buildCandidate();
    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    // Suggestion IS marked as notified (updateAndCount succeeded with 1)
    // to prevent duplicate notifications on the next generation cycle.
    expect(updateAndCountMock).toHaveBeenCalledTimes(1);
  });

  it('should return false when updateAndCount itself fails', async () => {
    updateAndCountMock.mockRejectedValue(new Error('Update failed'));

    const candidate = buildCandidate();
    const result = await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    expect(result).toBe(false);
    expect(createOrReplaceScopedMock).not.toHaveBeenCalled();
  });

  it('should use suggestion type in the notification scope for deduplication', async () => {
    const candidate = buildCandidate({
      type: SuggestionType.BEHAVIOR_ADVICE,
      isNotificationEligible: true,
      triggerType: TriggerType.EVENT,
      confidence: SuggestionConfidence.HIGH,
      priorityScore: 750,
    });

    await service.escalateIfNeeded(
      'user-1',
      'sug-1',
      candidate,
      '2026-07-09',
      buildCopy(),
    );

    const callArgs = createOrReplaceScopedMock.mock.calls[0]!;
    expect(callArgs[2].source).toBe('today_suggestion_behavior_advice');
  });
});
