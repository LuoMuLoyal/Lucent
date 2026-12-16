import { readGeneratedBy } from './message.js';
import { Conversation } from './conversation.js';

describe('message generatedBy', () => {
  it('accepts a complete provenance record and drops malformed legacy JSON', () => {
    expect(
      readGeneratedBy({
        providerName: 'Gateway',
        modelId: 'deepseek-chat',
        modelName: 'DeepSeek Chat',
        reasoningEffort: 'low',
      }),
    ).toEqual({
      providerName: 'Gateway',
      modelId: 'deepseek-chat',
      modelName: 'DeepSeek Chat',
      reasoningEffort: 'low',
    });
    expect(readGeneratedBy(null)).toBeNull();
    expect(readGeneratedBy('text')).toBeNull();
    expect(
      readGeneratedBy({ providerName: '', modelId: 'm', modelName: 'n' }),
    ).toBeNull();
    expect(
      readGeneratedBy({
        providerName: 'p',
        modelId: 'm',
        modelName: 'n',
        reasoningEffort: 3,
      }),
    ).toBeNull();
  });

  it('stores provenance only on the assistant message of a turn', () => {
    const conversation = Conversation.create({
      id: 'c1',
      userId: 'u1',
      title: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    const planned = conversation.planTurn({
      incoming: [{ role: 'user', content: 'hello' }],
      assistantContent: 'hi',
      usedTools: [],
      generatedBy: {
        providerName: 'Gateway',
        modelId: 'deepseek-chat',
        modelName: 'DeepSeek Chat',
        reasoningEffort: null,
      },
      assistantAt: new Date('2026-01-01T00:00:02Z'),
    });
    expect('turn' in planned).toBe(true);
    if (!('turn' in planned)) return;
    const [user, assistant] = planned.turn.messages;
    expect(user?.generatedBy).toBeNull();
    expect(assistant?.generatedBy).toEqual({
      providerName: 'Gateway',
      modelId: 'deepseek-chat',
      modelName: 'DeepSeek Chat',
      reasoningEffort: null,
    });
  });
});
