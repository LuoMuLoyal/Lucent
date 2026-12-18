import { describe, expect, it, vi } from 'vitest';
import { Conversations } from './conversation.js';
import type {
  ConversationRepositoryPort,
  ConversationSummary,
} from '../../domain/conversation/conversations.js';
import type { ConversationState } from '../../domain/conversation/conversation.js';
import type { AssistantMemoryService } from '../services/memory.js';

function conversationState(
  overrides: Partial<ConversationState> = {},
): ConversationState {
  const now = new Date('2026-12-18T00:00:00.000Z');
  return {
    id: 'conv-1',
    userId: 'u1',
    title: '标题',
    status: 'active',
    messages: [],
    lastMessageAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function buildConversations() {
  const target = conversationState({
    id: 'conv-2',
    title: '目标会话',
    status: 'archived',
  });
  const previous = conversationState({ id: 'conv-1', status: 'active' });
  const repository = {
    find: vi.fn((_userId: string, conversationId: string) =>
      Promise.resolve(
        conversationId === 'conv-2'
          ? { ...target, status: 'active' as const }
          : null,
      ),
    ),
    findActive: vi.fn(() => Promise.resolve(previous)),
    activate: vi.fn(() => Promise.resolve()),
    create: vi.fn(),
    save: vi.fn(),
    appendTurn: vi.fn(),
    appendAssistantMessage: vi.fn(),
    listRecent: vi.fn(() => Promise.resolve([] as ConversationSummary[])),
    findRecentRegeneration: vi.fn(),
    createRegeneration: vi.fn(),
  };
  const memory = {
    scheduleExtraction: vi.fn(() => Promise.resolve()),
    buildMemoryBlock: vi.fn(() => Promise.resolve('')),
    deleteAllForUser: vi.fn(() => Promise.resolve({ cleared: 0 })),
  };
  const conversations = new Conversations(
    repository as unknown as ConversationRepositoryPort,
    memory as unknown as AssistantMemoryService,
    {} as never,
  );
  return { conversations, repository, memory };
}

describe('Conversations.open', () => {
  it('schedules memory extraction for the conversation it archives', async () => {
    const { conversations, repository, memory } = buildConversations();

    const outcome = await conversations.open('u1', 'conv-2');

    expect(outcome.ok).toBe(true);
    expect(repository.activate).toHaveBeenCalledWith('u1', 'conv-2');
    expect(memory.scheduleExtraction).toHaveBeenCalledWith('u1', 'conv-1');
  });

  it('does not extract when the target was already the active conversation', async () => {
    const { conversations, repository, memory } = buildConversations();
    repository.findActive.mockResolvedValue(
      conversationState({ id: 'conv-2', status: 'active' }),
    );

    const outcome = await conversations.open('u1', 'conv-2');

    expect(outcome.ok).toBe(true);
    expect(repository.activate).toHaveBeenCalledWith('u1', 'conv-2');
    expect(memory.scheduleExtraction).not.toHaveBeenCalled();
  });
});
