/**
 * Prisma mapping tests for `PrismaConversations`.
 *
 * These cover the boundary the aggregate cannot: row -> domain mapping (message
 * ordering repair, `usedTools` normalisation, soft-delete predicate) and the
 * statement shape of the writes. The rules themselves are covered by
 * `domain/conversation/conversation.spec.ts`.
 */
import { AssistantConversationStatus } from '../../../../common/contracts/prisma.js';
import { PrismaConversations } from './conversations.js';
import type { PrismaService } from '../../../../prisma/index.js';

const T0 = new Date('2026-10-25T08:00:00.000Z');

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'conv-1',
    userId: 'user-1',
    title: 'hello',
    status: AssistantConversationStatus.active,
    lastMessageAt: T0,
    createdAt: T0,
    updatedAt: T0,
    messages: [],
    ...overrides,
  };
}

function messageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'm1',
    conversationId: 'conv-1',
    userId: 'user-1',
    role: 'assistant',
    content: 'a',
    usedTools: [],
    attachmentIds: [],
    generatedBy: null,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

function buildConversation() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    select: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    updateAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.updateAndCount.mockResolvedValue(1);
  return collection;
}

function buildMessages() {
  return { create: vi.fn().mockResolvedValue({}) };
}

function buildRegenerations() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    orderBy: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  return collection;
}

describe('PrismaConversations', () => {
  let repository: PrismaConversations;
  let conversations: ReturnType<typeof buildConversation>;
  let messages: ReturnType<typeof buildMessages>;
  let regenerations: ReturnType<typeof buildRegenerations>;
  let prisma: PrismaService;

  beforeEach(() => {
    conversations = buildConversation();
    messages = buildMessages();
    regenerations = buildRegenerations();
    const orm = {
      AssistantConversation: conversations,
      AssistantRegeneration: regenerations,
    };
    prisma = {
      orm,
      db: {
        transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            orm: {
              public: {
                AssistantConversation: conversations,
                AssistantMessage: messages,
              },
            },
          }),
        ),
      },
    } as unknown as PrismaService;

    repository = new PrismaConversations(prisma);
  });

  it('excludes deleted conversations from every load', async () => {
    conversations.first.mockResolvedValue(null);

    await repository.find('user-1', 'conv-1');

    expect(conversations.where).toHaveBeenCalledWith({
      id: 'conv-1',
      userId: 'user-1',
    });
    const filter = conversations.where.mock.calls.find(
      (call) => typeof call[0] === 'function',
    )?.[0] as ((row: unknown) => unknown) | undefined;
    const neq = vi.fn(() => 'status-not-deleted');
    expect(filter?.({ status: { neq } })).toBe('status-not-deleted');
    expect(neq).toHaveBeenCalledWith(AssistantConversationStatus.deleted);
  });

  it('orders messages by createdAt ascending', async () => {
    conversations.first.mockResolvedValue(row() as never);

    await repository.findActive('user-1');

    expect(conversations.where).toHaveBeenCalledWith({
      userId: 'user-1',
      status: AssistantConversationStatus.active,
    });
    expect(conversations.include).toHaveBeenCalledWith(
      'messages',
      expect.any(Function),
    );
    const includeRefine = conversations.include.mock.calls[0]?.[1] as (
      child: unknown,
    ) => unknown;
    const child = { orderBy: vi.fn(() => 'ordered') };
    includeRefine(child);
    expect(child.orderBy).toHaveBeenCalledWith(expect.any(Function));
  });

  it('repairs rows whose messages share a millisecond', async () => {
    conversations.first.mockResolvedValue(
      row({
        messages: [
          messageRow({ id: 'm1', role: 'user', content: 'q' }),
          messageRow({ id: 'm2', role: 'assistant', content: 'a' }),
        ],
      }) as never,
    );

    const state = await repository.find('user-1', 'conv-1');

    expect(state?.messages[1]?.createdAt.getTime()).toBe(T0.getTime() + 1);
  });

  it('drops non-string entries from usedTools', async () => {
    conversations.first.mockResolvedValue(
      row({
        messages: [
          messageRow({
            usedTools: ['get_user_profile', 42, { x: 1 }],
          }),
        ],
      }) as never,
    );

    const state = await repository.find('user-1', 'conv-1');

    expect(state?.messages[0]?.usedTools).toEqual(['get_user_profile']);
  });

  it('archives the other active conversations and activates this one', async () => {
    await repository.activate('user-1', 'conv-1');

    expect(conversations.where).toHaveBeenCalledWith({
      userId: 'user-1',
      status: AssistantConversationStatus.active,
    });
    expect(conversations.where).toHaveBeenCalledWith({
      id: 'conv-1',
      userId: 'user-1',
    });
    expect(conversations.updateAndCount).toHaveBeenNthCalledWith(1, {
      status: AssistantConversationStatus.archived,
    });
    expect(conversations.updateAndCount).toHaveBeenNthCalledWith(2, {
      status: AssistantConversationStatus.active,
    });
  });

  it('writes every turn message with the timestamp the aggregate assigned', async () => {
    conversations.first.mockResolvedValue(row() as never);

    const userAt = new Date(T0.getTime() - 1);
    await repository.appendTurn({
      conversationId: 'conv-1',
      userId: 'user-1',
      title: 'hello',
      assistantAt: T0,
      messages: [
        {
          role: 'user',
          content: 'q',
          usedTools: [],
          attachmentIds: [],
          generatedBy: null,
          createdAt: userAt,
        },
        {
          role: 'assistant',
          content: 'a',
          usedTools: [],
          attachmentIds: [],
          generatedBy: null,
          createdAt: T0,
        },
      ],
    });

    const calls = messages.create.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]?.[0]).toEqual(
      expect.objectContaining({ role: 'user', createdAt: userAt }),
    );
    expect(calls[1]?.[0]).toEqual(
      expect.objectContaining({ role: 'assistant', createdAt: T0 }),
    );
    expect(conversations.updateAndCount).toHaveBeenCalledWith({
      title: 'hello',
      lastMessageAt: T0,
    });
  });

  it('only reports a regeneration that is inside the idempotency window', async () => {
    await repository.findRecentRegeneration('conv-1', 'm1');

    expect(regenerations.where).toHaveBeenCalledWith({
      conversationId: 'conv-1',
      sourceMessageId: 'm1',
    });
    const filter = regenerations.where.mock.calls.find(
      (call) => typeof call[0] === 'function',
    )?.[0] as ((row: unknown) => unknown) | undefined;
    const gte = vi.fn((since: Date) => since);
    filter?.({ createdAt: { gte } });
    expect(gte.mock.calls[0]?.[0]).toBeInstanceOf(Date);
  });
});
