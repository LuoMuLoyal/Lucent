import { describe, expect, it } from 'vitest';
import { AssistantService } from './assistant.js';
import { AssistantPolicyService } from '../services/policy.js';
import { TOOL_NAMES } from '../../domain/policies/tool-permission.js';
import type { ModelExecutionService } from '../../../models/index.js';

function makeService(
  resolved: Awaited<ReturnType<ModelExecutionService['resolveTurnModel']>>,
) {
  const foundation = {
    phase: 'foundation' as const,
    chatModelConfigured: false,
    interactiveChatReady: false,
    langGraphReady: true,
    ragEnabled: false,
    retrievalAvailable: true,
    oagAvailable: true,
    hypergraphAvailable: true,
    memoryAvailable: true,
    graphNodeNames: [],
    toolNames: TOOL_NAMES,
    implementedToolNames: TOOL_NAMES,
    contextSources: [
      'health_profile',
      'daily_records',
      'sleep_records',
      'current_medicines',
    ] as const,
  };
  const settings = {
    assistantEnabled: true,
    assistantMemoryEnabled: false,
    assistantContext: {
      healthProfile: true,
      records: true,
      sleepRecords: true,
      currentMedicines: true,
    },
    updatedAt: null,
  };
  return new AssistantService(
    { getSettings: () => Promise.resolve(settings) } as never,
    new AssistantPolicyService(),
    {} as never,
    {} as never,
    {} as never,
    { getFoundationCapabilities: () => foundation } as never,
    { listRuntime: () => Promise.resolve([]) } as never,
    { listEnabled: () => Promise.resolve([]) } as never,
    { get: () => 'pgvector' } as never,
    { resolveTurnModel: () => Promise.resolve(resolved) } as never,
  );
}

describe('AssistantService capabilities with effective user model', () => {
  it('reports the effective user model, modalities, and disables tools when unsupported', async () => {
    const service = makeService({
      binding: null,
      unavailable: null,
      generatedBy: {
        providerName: 'Gateway',
        modelId: 'vision-model',
        modelName: 'Vision Model',
        reasoningEffort: null,
      },
      info: {
        source: 'user',
        providerName: 'Gateway',
        modelId: 'vision-model',
        modelName: 'Vision Model',
        reasoningEffort: null,
        availableEfforts: [],
        defaultEffort: null,
        capabilities: {
          input: ['text', 'image'],
          toolUse: false,
          structuredOutput: 'none',
        },
        configVersion: 'p1:m1:c1:v1:default',
        usable: true,
        unavailableReason: null,
        generatedBy: null,
      },
    });
    const view = await service.getCapabilities('u1');
    expect(view.chatModelConfigured).toBe(true);
    expect(view.interactiveChatReady).toBe(true);
    expect(view.inputModalities).toEqual(['text', 'image']);
    expect(view.model).toMatchObject({
      source: 'user',
      modelId: 'vision-model',
      usable: true,
      availableEfforts: [],
    });
    expect(view.tools.length).toBeGreaterThan(0);
    expect(
      view.tools.every(
        (tool) => tool.disabledReason === 'model_tool_unsupported',
      ),
    ).toBe(true);
  });

  it('distinguishes revoked authorization from missing model configuration', async () => {
    const service = makeService({
      binding: null,
      unavailable: {
        source: 'user',
        reason: 'auth_unavailable',
        providerName: 'Gateway',
        modelId: 'm1',
        modelName: 'Model',
      },
      generatedBy: null,
      info: {
        source: 'user',
        providerName: 'Gateway',
        modelId: 'm1',
        modelName: 'Model',
        reasoningEffort: null,
        availableEfforts: [],
        defaultEffort: null,
        capabilities: {
          input: ['text'],
          toolUse: false,
          structuredOutput: 'none',
        },
        configVersion: null,
        usable: false,
        unavailableReason: 'auth_unavailable',
        generatedBy: null,
      },
    });
    const view = await service.getCapabilities('u1');
    expect(view.chatModelConfigured).toBe(false);
    expect(view.interactiveChatReady).toBe(false);
    expect(view.inputModalities).toEqual([]);
    expect(view.model?.unavailableReason).toBe('auth_unavailable');
    expect(
      view.tools.every((tool) => tool.disabledReason === 'model_auth_required'),
    ).toBe(true);
  });
});
