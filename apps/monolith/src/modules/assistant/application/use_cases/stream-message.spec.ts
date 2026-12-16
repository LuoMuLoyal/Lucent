import { describe, expect, it, vi } from 'vitest';
import { AssistantStreamOrchestratorService } from './stream-message.js';
import type { ModelExecutionService } from '../../../models/index.js';
import type { ModelExecutionBinding } from '../../../models/index.js';

const binding: ModelExecutionBinding = {
  source: 'user',
  bindingKey: 'user:u1:p1:m1:c1:1:2:low',
  providerId: 'p1',
  connectionId: 'c1',
  connectionVersion: 1,
  authMethod: 'api_key',
  configVersion: 'p1:m1:c1:v2:low',
  providerName: 'Gateway',
  protocol: 'openai-completions',
  baseUrl: 'https://gateway.example/v1',
  apiKey: 'sk-user',
  headers: {},
  wireModelId: 'deepseek-chat',
  modelName: 'DeepSeek Chat',
  capabilities: { input: ['text'], toolUse: true, structuredOutput: 'tools' },
  thinking: {
    supported: true,
    defaultEffort: null,
    levels: [{ effort: 'low', wire: 'low' }],
  },
  reasoningEffort: 'low',
  contextWindow: 64_000,
  maxOutputTokens: 4096,
  compat: null,
  timeoutMs: 30_000,
  temperature: 0.2,
};

function makeService(options: {
  resolved?: Awaited<ReturnType<ModelExecutionService['createTurnModel']>>;
}) {
  const model = { marker: 'user-model' };
  const runConversation = vi.fn().mockResolvedValue({
    toolResults: [],
    finalContent: 'answer',
    streamedContent: true,
    selectedTools: [],
    validationFlags: {
      hasEmptyResults: false,
      hasPartialCoverage: false,
      hasAmbiguities: false,
      missingProposedActions: false,
    },
    stopReason: 'answered',
  });
  const persistTurn = vi.fn().mockResolvedValue({ id: 'conv-1' });
  const generatedBy = {
    providerName: 'Gateway',
    modelId: 'deepseek-chat',
    modelName: 'DeepSeek Chat',
    reasoningEffort: 'low' as const,
  };
  const resolved = options.resolved ?? {
    model,
    resolved: {
      binding,
      unavailable: null,
      generatedBy,
      info: {
        source: 'user' as const,
        providerName: 'Gateway',
        modelId: 'deepseek-chat',
        modelName: 'DeepSeek Chat',
        reasoningEffort: 'low' as const,
        availableEfforts: ['low' as const],
        defaultEffort: null,
        capabilities: binding.capabilities,
        configVersion: binding.configVersion,
        usable: true,
        unavailableReason: null,
        generatedBy,
      },
    },
  };
  const modelExecution = {
    createTurnModel: vi.fn().mockResolvedValue(resolved),
  } as unknown as ModelExecutionService;
  const agentRuntime = {
    describeFoundation: () => ({
      phase: 'foundation',
      chatModelConfigured: true,
      interactiveChatReady: true,
      langGraphReady: true,
      ragEnabled: false,
      retrievalAvailable: false,
      oagAvailable: false,
      hypergraphAvailable: false,
      graphNodeNames: [],
      toolNames: [],
      implementedToolNames: [],
      contextSources: [],
    }),
    runConversation,
  };
  const service = new AssistantStreamOrchestratorService(
    agentRuntime as never,
    {
      getSettings: () =>
        Promise.resolve({
          assistantEnabled: true,
          assistantMemoryEnabled: false,
          assistantAgentMode: 'default',
          assistantContext: {
            healthProfile: true,
            records: true,
            sleepRecords: true,
            currentMedicines: true,
          },
        }),
    } as never,
    {
      evaluate: () => ({
        interactiveChatReady: true,
        enabledContextSources: [],
        contextPermittedToolNames: [],
        executableToolNames: [],
        enabledToolNames: [],
        toolCapabilities: [],
      }),
    } as never,
    { executeMany: vi.fn().mockResolvedValue([]) } as never,
    { persistTurn } as never,
    { recordLlmCall: vi.fn(), recordCacheAccess: vi.fn() } as never,
    modelExecution,
  );
  return { service, via: { runConversation, persistTurn, modelExecution } };
}

describe('AssistantStreamOrchestratorService turn binding', () => {
  it('passes the resolved model and binding into the turn and persists provenance', async () => {
    const { service, via } = makeService({});
    const result = await service
      .streamMessages(
        'u1',
        { messages: [{ role: 'user', content: 'hello' }] },
        'en',
        vi.fn(),
      )
      .match(
        (value) => value,
        (failure) => {
          throw new Error(failure.code);
        },
      );

    const runInput = via.runConversation.mock.calls[0]?.[0] as {
      chatModel: unknown;
      modelBinding: unknown;
    };
    expect(runInput.chatModel).toEqual({ marker: 'user-model' });
    expect(runInput.modelBinding).toBe(binding);
    expect(via.persistTurn.mock.calls[0]?.[0]).toMatchObject({
      generatedBy: {
        providerName: 'Gateway',
        modelId: 'deepseek-chat',
        modelName: 'DeepSeek Chat',
        reasoningEffort: 'low',
      },
    });
    expect(result.generatedBy).toEqual({
      providerName: 'Gateway',
      modelId: 'deepseek-chat',
      modelName: 'DeepSeek Chat',
      reasoningEffort: 'low',
    });
  });

  it('fails with MODEL_NOT_USABLE instead of falling back to the operator model', async () => {
    const { service, via } = makeService({
      resolved: {
        model: null,
        resolved: {
          binding: null,
          unavailable: {
            source: 'user',
            reason: 'auth_unavailable',
            providerName: 'Gateway',
            modelId: 'deepseek-chat',
            modelName: 'DeepSeek Chat',
          },
          generatedBy: null,
          info: {
            source: 'user',
            providerName: 'Gateway',
            modelId: 'deepseek-chat',
            modelName: 'DeepSeek Chat',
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
        },
      },
    });
    const outcome = await service
      .streamMessages(
        'u1',
        { messages: [{ role: 'user', content: 'hello' }] },
        'en',
        vi.fn(),
      )
      .match(
        () => ({ ok: true as const }),
        (failure) => ({ ok: false as const, failure }),
      );
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.failure.code).toBe('MODEL_NOT_USABLE');
      expect(outcome.failure.kind).toBe('conflict');
    }
    expect(via.runConversation).not.toHaveBeenCalled();
  });
});
