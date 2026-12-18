import { describe, expect, it, vi } from 'vitest';
import { AssistantStreamOrchestratorService } from './stream-message.js';
import type { ModelExecutionService } from '../../../models/index.js';
import type { ModelExecutionBinding } from '../../../models/index.js';
import { ConversationThreadLock } from '../services/conversation-thread-lock.js';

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
  bindingOverride?: ModelExecutionBinding;
  attachments?: unknown;
  toolResults?: unknown[];
}) {
  const model = { marker: 'user-model' };
  const runConversation = vi.fn().mockResolvedValue({
    toolResults: options.toolResults ?? [],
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
  const effectiveBinding = options.bindingOverride ?? binding;
  const resolved = options.resolved ?? {
    model,
    resolved: {
      binding: effectiveBinding,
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
        capabilities: effectiveBinding.capabilities,
        configVersion: effectiveBinding.configVersion,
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
      memoryAvailable: true,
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
    new ConversationThreadLock(),
    modelExecution,
    options.attachments as never,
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

  it('projects stored summary confidenceNote and sourceVersion into toolDetails', async () => {
    const { service } = makeService({
      toolResults: [
        {
          name: 'get_today_summary',
          data: {
            coverage: { status: 'complete', reason: null },
            confidence: { level: 'high', reason: 'stored summary' },
            source: {
              tool: 'get_today_summary',
              generatedAt: '2026-12-18T00:00:00.000Z',
              tables: ['historical_ai_summary'],
            },
            result: {
              summary: {
                confidenceNote: '基于昨日摘要生成',
                sourceVersion: 7,
              },
              found: true,
            },
          },
        },
      ],
    });

    const result = await service
      .streamMessages(
        'u1',
        { messages: [{ role: 'user', content: '昨天总结' }] },
        'zh-CN',
        vi.fn(),
      )
      .match(
        (value) => value,
        (failure) => {
          throw new Error(failure.code);
        },
      );

    expect(result.toolDetails).toEqual([
      expect.objectContaining({
        name: 'get_today_summary',
        confidenceNote: '基于昨日摘要生成',
        sourceVersion: '7',
      }),
    ]);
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

describe('AssistantStreamOrchestratorService image input', () => {
  it('rejects new attachments before calling the model when the binding lacks image input', async () => {
    const { service, via } = makeService({
      bindingOverride: {
        ...binding,
        capabilities: {
          input: ['text'],
          toolUse: true,
          structuredOutput: 'tools',
        },
      },
    });
    const outcome = await service
      .streamMessages(
        'u1',
        {
          messages: [
            {
              role: 'user',
              content: 'what is this?',
              attachmentIds: ['11111111-1111-4111-8111-111111111111'],
            },
          ],
        },
        'en',
        vi.fn(),
      )
      .match(
        () => ({ ok: true as const }),
        (failure) => ({ ok: false as const, failure }),
      );
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.failure.code).toBe('MODEL_INPUT_UNSUPPORTED');
    }
    expect(via.runConversation).not.toHaveBeenCalled();
  });

  it('loads owned image bytes into data URLs and persists attachment ids', async () => {
    const attachmentIds = ['11111111-1111-4111-8111-111111111111'];
    const loadForModel = vi.fn(() => ({
      match: (ok: (value: unknown) => unknown) =>
        Promise.resolve(
          ok([
            {
              id: attachmentIds[0],
              contentType: 'image/png',
              sizeBytes: 12,
              dataBase64: 'AAAA',
            },
          ]),
        ),
    }));
    const { service, via } = makeService({
      bindingOverride: {
        ...binding,
        capabilities: {
          input: ['text', 'image'],
          toolUse: true,
          structuredOutput: 'tools',
        },
      },
      attachments: { loadForModel },
    });
    await service
      .streamMessages(
        'u1',
        {
          messages: [
            {
              role: 'user',
              content: 'describe',
              attachmentIds,
            },
          ],
        },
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
      userMessageImages: string[];
    };
    expect(runInput.userMessageImages).toEqual(['data:image/png;base64,AAAA']);
    const persisted = via.persistTurn.mock.calls[0]?.[0] as {
      messages: Array<{ attachmentIds?: string[] }>;
    };
    expect(persisted.messages[0]?.attachmentIds).toEqual(attachmentIds);
  });
});
