import { resolveEffectiveEffort, validateSelectionInput } from './selection.js';
import type { ModelRecord } from '../model/model.js';

const model: ModelRecord = {
  id: 'm1',
  providerId: 'p1',
  userId: 'u1',
  wireModelId: 'deepseek-chat',
  displayName: 'DeepSeek',
  protocol: 'openai-completions',
  capabilities: { input: ['text'], toolUse: true, structuredOutput: 'tools' },
  thinking: {
    supported: true,
    defaultEffort: 'high',
    levels: [
      { effort: 'low', wire: 'low' },
      { effort: 'high', wire: 'high' },
    ],
  },
  contextWindow: null,
  maxOutputTokens: null,
  templateModelId: null,
  catalogVersion: null,
  configVersion: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

describe('selection rules', () => {
  it('allows the deployment default with no effort', () => {
    expect(
      validateSelectionInput({
        modelId: null,
        reasoningEffort: null,
        model: null,
      }),
    ).toEqual({ ok: true, value: { modelId: null, reasoningEffort: null } });
    expect(
      validateSelectionInput({
        modelId: null,
        reasoningEffort: 'high',
        model: null,
      }).ok,
    ).toBe(false);
  });

  it('rejects efforts not declared by the model, including explicit off', () => {
    expect(
      validateSelectionInput({
        modelId: 'm1',
        reasoningEffort: 'off',
        model,
      }).ok,
    ).toBe(false);
    expect(
      validateSelectionInput({
        modelId: 'm1',
        reasoningEffort: 'low',
        model,
      }),
    ).toEqual({ ok: true, value: { modelId: 'm1', reasoningEffort: 'low' } });
  });

  it('resolves null effort to the model default and fails stale explicit effort', () => {
    expect(resolveEffectiveEffort(model, null)).toEqual({
      ok: true,
      effort: 'high',
    });
    expect(resolveEffectiveEffort(model, 'high')).toEqual({
      ok: true,
      effort: 'high',
    });
    expect(resolveEffectiveEffort(model, 'medium').ok).toBe(false);
  });
});
