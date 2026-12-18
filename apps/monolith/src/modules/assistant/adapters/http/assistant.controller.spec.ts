const openSse = vi.fn();
const writeSseEvent = vi.fn();
const endSse = vi.fn();

vi.mock('../../../../common/index.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    // Controllers open SSE streams through `openSse`, which bundles the
    // admission check with `prepareSse` (2026-11-28 connection limits). There is
    // deliberately no `prepareSse` mock here: the controller never calls it
    // directly, and a mock nobody invokes only hides that fact.
    openSse: (...args: unknown[]): void => {
      openSse(...args);
    },
    writeSseEvent: (...args: unknown[]): void => {
      writeSseEvent(...args);
    },
    endSse: (...args: unknown[]): void => {
      endSse(...args);
    },
  };
});

import { Test, type TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  SseConnectionRegistry,
  SseProblemDetailsMapper,
} from '../../../../common/index.js';
import { okAsync, errAsync } from '../../../../common/result/index.js';
import { createDomainFailure } from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantService } from '../../application/use_cases/assistant.js';
import { AuditLogService } from '../../../audit-log/index.js';

/**
 * Minimal Fastify reply double for the SSE endpoints. `getHeaders()` mirrors
 * the headers Fastify has registered but not yet applied (e.g. `@fastify/cors`)
 * — the raw SSE head write must carry them over explicitly.
 *
 * `writeHead` 是断言点：这些头一旦没写到裸 socket，浏览器客户端会直接断开流，
 * 而单元测试里的 mock reply 不经过 Fastify 插件链，正是能抓到这个的少数位置之一。
 */
function createMockReply(
  headers: Record<string, string> = {},
): FastifyReply & { raw: { writeHead: ReturnType<typeof vi.fn> } } {
  return {
    raw: { writeHead: vi.fn(), write: vi.fn(), end: vi.fn() },
    getHeaders: () => headers,
  } as unknown as FastifyReply & {
    raw: { writeHead: ReturnType<typeof vi.fn> };
  };
}

describe('AssistantController', () => {
  let controller: AssistantController;
  let service: vi.Mocked<AssistantService>;
  let auditLogService: vi.Mocked<AuditLogService>;
  let sseRegistry: SseConnectionRegistry;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AssistantController],
      providers: [
        {
          provide: AssistantService,
          useValue: {
            getCapabilities: vi.fn(),
            listRecentConversations: vi.fn(),
            getLatestConversation: vi.fn(),
            openConversation: vi.fn(),
            clearLatestConversation: vi.fn(),
            confirmProposal: vi.fn(),
            renameConversation: vi.fn(),
            deleteConversation: vi.fn(),
            clearAssistantMemory: vi.fn(),
            getFoundationCapabilities: vi.fn(),
            streamMessages: vi.fn(),
            regenerateConversation: vi.fn(),
          },
        },
        {
          provide: SseConnectionRegistry,
          useValue: {
            register: vi.fn(),
            unregister: vi.fn(),
            closeAll: vi.fn(),
          },
        },
        {
          provide: AuditLogService,
          useValue: { logFireAndForget: vi.fn() },
        },
        {
          provide: SseProblemDetailsMapper,
          useValue: {
            build: vi.fn().mockReturnValue({
              type: 'https://api.lumos.example/problems/forbidden',
              title: 'common.problem_forbidden_title',
              detail: 'common.problem_forbidden_detail',
              code: 'FORBIDDEN',
              retryable: false,
              status: 'client_error',
            }),
          },
        },
      ],
    }).compile();

    controller = module.get(AssistantController);
    service = module.get(AssistantService);
    auditLogService = module.get(AuditLogService);
    sseRegistry = module.get(SseConnectionRegistry);
  });

  it('returns the authenticated user assistant capability resource', async () => {
    service.getCapabilities.mockResolvedValue({
      phase: 'foundation',
      assistantEnabled: true,
      assistantMemoryEnabled: false,
      assistantContext: {
        healthProfile: true,
        records: true,
        sleepRecords: false,
        currentMedicines: true,
      },
      chatModelConfigured: true,
      interactiveChatReady: false,
      model: null,
      inputModalities: ['text'],
      langGraphReady: true,
      streamingSupported: true,
      streamingTransport: 'sse',
      markdownRenderingRecommended: true,
      ragEnabled: false,
      memoryAvailable: false,
      memoryUnavailableReason: null,
      deploymentNotices: [],
      tools: [],
      externalServers: [],
      skills: [],
      updatedAt: '2026-06-17T12:00:00.000Z',
    });

    await expect(
      controller.getCapabilities({
        sub: 'u1',
        email: 'a@b.c',
        status: 'active',
      }),
    ).resolves.toEqual({
      phase: 'foundation',
      assistantEnabled: true,
      assistantMemoryEnabled: false,
      assistantContext: {
        healthProfile: true,
        records: true,
        sleepRecords: false,
        currentMedicines: true,
      },
      chatModelConfigured: true,
      interactiveChatReady: false,
      model: null,
      inputModalities: ['text'],
      langGraphReady: true,
      streamingSupported: true,
      streamingTransport: 'sse',
      markdownRenderingRecommended: true,
      ragEnabled: false,
      memoryAvailable: false,
      memoryUnavailableReason: null,
      deploymentNotices: [],
      tools: [],
      externalServers: [],
      skills: [],
      updatedAt: '2026-06-17T12:00:00.000Z',
    });
    expect(service.getCapabilities).toHaveBeenCalledWith('u1');
  });

  it('returns the recent persisted conversation list resource', async () => {
    service.listRecentConversations.mockResolvedValue([
      {
        id: 'conversation-2',
        title: '最近睡眠怎样？',
        status: 'active',
        lastMessageAt: '2026-06-18T10:00:00.000Z',
        createdAt: '2026-06-18T09:55:00.000Z',
        updatedAt: '2026-06-18T10:00:00.000Z',
      },
      {
        id: 'conversation-1',
        title: '昨天头痛是为什么？',
        status: 'archived',
        lastMessageAt: '2026-06-17T10:00:00.000Z',
        createdAt: '2026-06-17T09:55:00.000Z',
        updatedAt: '2026-06-17T10:00:00.000Z',
      },
    ]);

    await expect(
      controller.listRecentConversations({
        sub: 'u1',
        email: 'a@b.c',
        status: 'active',
      }),
    ).resolves.toEqual([
      {
        id: 'conversation-2',
        title: '最近睡眠怎样？',
        status: 'active',
        lastMessageAt: '2026-06-18T10:00:00.000Z',
        createdAt: '2026-06-18T09:55:00.000Z',
        updatedAt: '2026-06-18T10:00:00.000Z',
      },
      {
        id: 'conversation-1',
        title: '昨天头痛是为什么？',
        status: 'archived',
        lastMessageAt: '2026-06-17T10:00:00.000Z',
        createdAt: '2026-06-17T09:55:00.000Z',
        updatedAt: '2026-06-17T10:00:00.000Z',
      },
    ]);
    expect(service.listRecentConversations).toHaveBeenCalledWith('u1');
  });

  it('streams chunk, result, and done SSE events', async () => {
    // 带上真实头：`openSse` 内部会把这些头交给底层 `prepareSse`，否则插件注册的
    // CORS 头到不了裸 socket，浏览器会直接断开流。
    const response = createMockReply({
      'access-control-allow-origin': 'http://localhost:9100',
    });

    service.streamMessages.mockImplementation(
      (_userId, _dto, _language, onChunk) => {
        void Promise.resolve(onChunk({ content: 'Hello' }));
        return okAsync({
          conversationId: 'conversation-1',
          role: 'assistant',
          content: 'Hello there',
          usedTools: [],
          generatedBy: null,
          attachmentIds: [],
          attachments: [],
          generatedAt: '2026-06-17T12:00:00.000Z',
          proposedActions: [
            {
              id: 'proposal-create-1',
              type: 'create_daily_record',
              status: 'proposed',
              confirmationRequired: true,
              title: 'Save this record',
              summary: 'Ready to save one water record.',
              reason: 'Detected water intake.',
              previewFields: [
                {
                  label: 'Kind',
                  value: 'water',
                },
              ],
              target: {
                kind: 'daily_record_draft',
                label: '2026-06-18 water 300 ml',
                matchedBy: ['relative_today'],
                snapshot: {
                  kind: 'water',
                  occurredAt: '2026-06-18',
                  title: null,
                  value: '300',
                  unit: 'ml',
                  note: null,
                  payload: null,
                },
              },
              constraints: [
                'Must be confirmed by you before any write happens.',
              ],
              expiresAt: '2026-06-18T10:15:00.000Z',
              payloadVersion: 1,
              payload: {
                type: 'create_daily_record',
                draft: {
                  kind: 'water',
                  occurredAt: '2026-06-18',
                  title: null,
                  value: '300',
                  unit: 'ml',
                  note: null,
                  payload: null,
                },
              },
            },
          ],
        });
      },
    );

    await controller.streamMessages(
      { sub: 'u1', email: 'a@b.c', status: 'active' },
      {
        messages: [{ role: 'user', content: 'Hi' }],
      },
      'en-US',
      response,
    );

    // `openSse(reply, registry, language, userId)` — the admission check lives
    // inside it (2026-11-28 connection limits), so the controller hands over the
    // reply rather than the raw socket.
    expect(openSse).toHaveBeenCalledWith(response, sseRegistry, 'en-US', 'u1');
    expect(writeSseEvent).toHaveBeenNthCalledWith(1, response.raw, {
      event: 'chunk',
      data: { content: 'Hello' },
    });
    expect(writeSseEvent).toHaveBeenNthCalledWith(2, response.raw, {
      event: 'result',
      data: {
        conversationId: 'conversation-1',
        role: 'assistant',
        content: 'Hello there',
        usedTools: [],
        generatedBy: null,
        attachmentIds: [],
        attachments: [],
        generatedAt: '2026-06-17T12:00:00.000Z',
        proposedActions: [
          {
            id: 'proposal-create-1',
            type: 'create_daily_record',
            status: 'proposed',
            confirmationRequired: true,
            title: 'Save this record',
            summary: 'Ready to save one water record.',
            reason: 'Detected water intake.',
            previewFields: [
              {
                label: 'Kind',
                value: 'water',
              },
            ],
            target: {
              kind: 'daily_record_draft',
              label: '2026-06-18 water 300 ml',
              matchedBy: ['relative_today'],
              snapshot: {
                kind: 'water',
                occurredAt: '2026-06-18',
                title: null,
                value: '300',
                unit: 'ml',
                note: null,
                payload: null,
              },
            },
            constraints: ['Must be confirmed by you before any write happens.'],
            expiresAt: '2026-06-18T10:15:00.000Z',
            payloadVersion: 1,
            payload: {
              type: 'create_daily_record',
              draft: {
                kind: 'water',
                occurredAt: '2026-06-18',
                title: null,
                value: '300',
                unit: 'ml',
                note: null,
                payload: null,
              },
            },
          },
        ],
      },
    });
    expect(writeSseEvent).toHaveBeenNthCalledWith(3, response.raw, {
      event: 'done',
      data: {},
    });
    expect(endSse).toHaveBeenCalledWith(response.raw, sseRegistry);
  });

  it('returns the latest persisted conversation resource', async () => {
    service.getLatestConversation.mockResolvedValue({
      id: 'conversation-1',
      title: '最近睡眠怎样？',
      status: 'active',
      messages: [
        {
          role: 'user',
          content: '最近睡眠怎样？',
          usedTools: [],
          generatedBy: null,
          attachmentIds: [],
          attachments: [],
          createdAt: '2026-06-18T10:00:00.000Z',
        },
      ],
      lastMessageAt: '2026-06-18T10:00:00.000Z',
      createdAt: '2026-06-18T10:00:00.000Z',
      updatedAt: '2026-06-18T10:00:00.000Z',
    });

    await expect(
      controller.getLatestConversation({
        sub: 'u1',
        email: 'a@b.c',
        status: 'active',
      }),
    ).resolves.toEqual({
      id: 'conversation-1',
      title: '最近睡眠怎样？',
      status: 'active',
      messages: [
        {
          role: 'user',
          content: '最近睡眠怎样？',
          usedTools: [],
          generatedBy: null,
          attachmentIds: [],
          attachments: [],
          createdAt: '2026-06-18T10:00:00.000Z',
        },
      ],
      lastMessageAt: '2026-06-18T10:00:00.000Z',
      createdAt: '2026-06-18T10:00:00.000Z',
      updatedAt: '2026-06-18T10:00:00.000Z',
    });
    expect(service.getLatestConversation).toHaveBeenCalledWith('u1');
  });

  it('opens one persisted conversation resource', async () => {
    service.openConversation.mockReturnValue(
      okAsync({
        id: 'conversation-1',
        title: '最近睡眠怎样？',
        status: 'active',
        messages: [
          {
            role: 'user',
            content: '最近睡眠怎样？',
            usedTools: [],
            generatedBy: null,
            attachmentIds: [],
            attachments: [],
            createdAt: '2026-06-18T10:00:00.000Z',
          },
        ],
        lastMessageAt: '2026-06-18T10:00:00.000Z',
        createdAt: '2026-06-18T10:00:00.000Z',
        updatedAt: '2026-06-18T10:05:00.000Z',
      }),
    );

    await expect(
      controller.openConversation(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'conversation-1',
      ),
    ).resolves.toEqual({
      id: 'conversation-1',
      title: '最近睡眠怎样？',
      status: 'active',
      messages: [
        {
          role: 'user',
          content: '最近睡眠怎样？',
          usedTools: [],
          generatedBy: null,
          attachmentIds: [],
          attachments: [],
          createdAt: '2026-06-18T10:00:00.000Z',
        },
      ],
      lastMessageAt: '2026-06-18T10:00:00.000Z',
      createdAt: '2026-06-18T10:00:00.000Z',
      updatedAt: '2026-06-18T10:05:00.000Z',
    });
    expect(service.openConversation).toHaveBeenCalledWith(
      'u1',
      'conversation-1',
    );
  });

  it('clears the latest persisted conversation resource', async () => {
    service.clearLatestConversation.mockResolvedValue({
      cleared: true,
      archivedConversationId: 'conversation-1',
    });

    await expect(
      controller.clearLatestConversation({
        sub: 'u1',
        email: 'a@b.c',
        status: 'active',
      }),
    ).resolves.toEqual({
      cleared: true,
      archivedConversationId: 'conversation-1',
    });
    expect(service.clearLatestConversation).toHaveBeenCalledWith('u1');
  });

  it('confirms pending proposals and returns the decision resource', async () => {
    service.confirmProposal.mockReturnValue(
      okAsync({
        conversationId: 'conversation-1',
        decision: 'approved',
        status: 'approved',
        finalContent: '已确认。',
      }),
    );

    await expect(
      controller.confirmProposal(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'conversation-1',
        { proposalIds: ['proposal-1'], decision: 'approved' },
      ),
    ).resolves.toEqual({
      conversationId: 'conversation-1',
      decision: 'approved',
      status: 'approved',
      finalContent: '已确认。',
    });
    expect(service.confirmProposal).toHaveBeenCalledWith(
      'u1',
      'conversation-1',
      { proposalIds: ['proposal-1'], decision: 'approved' },
    );
    // The confirm audit record is written by AssistantProposalConfirmService so
    // that failing confirms are recorded too; the controller must not write a
    // second entry (that would double-count every successful confirm).
    expect(auditLogService.logFireAndForget).not.toHaveBeenCalled();
  });

  it('renames one persisted conversation resource', async () => {
    service.renameConversation.mockReturnValue(
      okAsync({
        id: 'conversation-1',
        title: '新标题',
        status: 'active',
        messages: [
          {
            role: 'user',
            content: '最近睡眠怎样？',
            usedTools: [],
            generatedBy: null,
            attachmentIds: [],
            attachments: [],
            createdAt: '2026-06-18T10:00:00.000Z',
          },
        ],
        lastMessageAt: '2026-06-18T10:00:00.000Z',
        createdAt: '2026-06-18T10:00:00.000Z',
        updatedAt: '2026-06-18T10:05:00.000Z',
      }),
    );

    await expect(
      controller.renameConversation(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'conversation-1',
        { title: '新标题' },
      ),
    ).resolves.toEqual({
      id: 'conversation-1',
      title: '新标题',
      status: 'active',
      messages: [
        {
          role: 'user',
          content: '最近睡眠怎样？',
          usedTools: [],
          generatedBy: null,
          attachmentIds: [],
          attachments: [],
          createdAt: '2026-06-18T10:00:00.000Z',
        },
      ],
      lastMessageAt: '2026-06-18T10:00:00.000Z',
      createdAt: '2026-06-18T10:00:00.000Z',
      updatedAt: '2026-06-18T10:05:00.000Z',
    });
    expect(service.renameConversation).toHaveBeenCalledWith(
      'u1',
      'conversation-1',
      '新标题',
    );
  });

  it('deletes one persisted conversation resource', async () => {
    service.deleteConversation.mockReturnValue(
      okAsync({
        id: 'conversation-1',
        title: '最近睡眠怎样？',
        status: 'deleted',
        messages: [],
        lastMessageAt: '2026-06-18T10:00:00.000Z',
        createdAt: '2026-06-18T10:00:00.000Z',
        updatedAt: '2026-06-18T10:05:00.000Z',
      }),
    );

    await expect(
      controller.deleteConversation(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'conversation-1',
      ),
    ).resolves.toEqual({
      id: 'conversation-1',
      title: '最近睡眠怎样？',
      status: 'deleted',
      messages: [],
      lastMessageAt: '2026-06-18T10:00:00.000Z',
      createdAt: '2026-06-18T10:00:00.000Z',
      updatedAt: '2026-06-18T10:05:00.000Z',
    });
    expect(service.deleteConversation).toHaveBeenCalledWith(
      'u1',
      'conversation-1',
    );
  });

  it('rethrows DomainFailureException when openConversation fails', async () => {
    service.openConversation.mockReturnValue(
      errAsync(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: 'Conversation not found.',
        }),
      ),
    );

    await expect(
      controller.openConversation(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'missing-conversation',
      ),
    ).rejects.toBeInstanceOf(DomainFailureException);
  });

  it('rethrows DomainFailureException when confirmProposal fails', async () => {
    service.confirmProposal.mockReturnValue(
      errAsync(
        createDomainFailure({
          kind: 'validation',
          code: 'VALIDATION_FAILED',
          detail: 'No pending proposal review.',
        }),
      ),
    );

    await expect(
      controller.confirmProposal(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'conversation-1',
        { proposalIds: ['proposal-1'], decision: 'approved' },
      ),
    ).rejects.toBeInstanceOf(DomainFailureException);
  });

  it('rethrows DomainFailureException when renameConversation fails', async () => {
    service.renameConversation.mockReturnValue(
      errAsync(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: 'Conversation not found.',
        }),
      ),
    );

    await expect(
      controller.renameConversation(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'missing-conversation',
        { title: 'new title' },
      ),
    ).rejects.toBeInstanceOf(DomainFailureException);
  });

  it('rethrows DomainFailureException when deleteConversation fails', async () => {
    service.deleteConversation.mockReturnValue(
      errAsync(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: 'Conversation not found.',
        }),
      ),
    );

    await expect(
      controller.deleteConversation(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        'missing-conversation',
      ),
    ).rejects.toBeInstanceOf(DomainFailureException);
  });

  it('erases assistant memories and returns the cleared count resource', async () => {
    service.clearAssistantMemory.mockResolvedValue({ cleared: 3 });

    await expect(
      controller.clearMemory({ sub: 'u1', email: 'a@b.c', status: 'active' }),
    ).resolves.toEqual({ cleared: 3 });
    expect(service.clearAssistantMemory).toHaveBeenCalledWith('u1');
    expect(auditLogService.logFireAndForget).toHaveBeenCalledWith({
      userId: 'u1',
      action: 'assistant.memory.clear',
      metadata: { deletedCount: 3 },
    });
  });

  it('streams an error SSE event when service throws', async () => {
    const response = createMockReply();
    service.streamMessages.mockRejectedValue(
      new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'forbidden',
      }),
    );

    await controller.streamMessages(
      { sub: 'u1', email: 'a@b.c', status: 'active' },
      {
        messages: [{ role: 'user', content: 'Hi' }],
      },
      'en-US',
      response,
    );

    expect(writeSseEvent).toHaveBeenCalledWith(response.raw, {
      event: 'error',
      data: {
        type: 'https://api.lumos.example/problems/forbidden',
        title: 'common.problem_forbidden_title',
        detail: 'common.problem_forbidden_detail',
        code: 'FORBIDDEN',
        retryable: false,
        status: 'client_error',
      },
    });
    expect(endSse).toHaveBeenCalledWith(response.raw, sseRegistry);
  });

  it('streams chunk, result, and done SSE events for regeneration', async () => {
    // Reply carries a plugin-registered CORS header; the raw SSE head write
    // must forward it or the browser blocks the stream.
    const response = createMockReply({
      'access-control-allow-origin': 'http://localhost:9100',
    });
    service.regenerateConversation.mockImplementation(
      (_userId, _conversationId, onChunk) => {
        void Promise.resolve(onChunk({ content: '新的' }));
        return okAsync({
          conversationId: 'conversation-1',
          role: 'assistant',
          content: '新的回答',
          usedTools: [],
          generatedBy: null,
          attachmentIds: [],
          attachments: [],
          generatedAt: '2026-08-17T12:00:00.000Z',
        });
      },
    );

    await controller.regenerateLastMessage(
      { sub: 'u1', email: 'a@b.c', status: 'active' },
      'conversation-1',
      'en-US',
      response,
    );

    expect(service.regenerateConversation).toHaveBeenCalledWith(
      'u1',
      'conversation-1',
      expect.any(Function),
    );
    // `openSse(reply, registry, language, userId)` — the admission check lives
    // inside it (2026-11-28 connection limits), so the controller hands over the
    // reply rather than the raw socket.
    expect(openSse).toHaveBeenCalledWith(response, sseRegistry, 'en-US', 'u1');
    expect(writeSseEvent).toHaveBeenNthCalledWith(1, response.raw, {
      event: 'chunk',
      data: { content: '新的' },
    });
    expect(writeSseEvent).toHaveBeenNthCalledWith(2, response.raw, {
      event: 'result',
      data: {
        conversationId: 'conversation-1',
        role: 'assistant',
        content: '新的回答',
        usedTools: [],
        generatedBy: null,
        attachmentIds: [],
        attachments: [],
        generatedAt: '2026-08-17T12:00:00.000Z',
      },
    });
    expect(writeSseEvent).toHaveBeenNthCalledWith(3, response.raw, {
      event: 'done',
      data: {},
    });
    expect(endSse).toHaveBeenCalledWith(response.raw, sseRegistry);
  });

  it('streams an error SSE event when regeneration fails', async () => {
    const response = createMockReply();
    service.regenerateConversation.mockRejectedValue(
      new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'regenerate-forbidden',
      }),
    );

    await controller.regenerateLastMessage(
      { sub: 'u1', email: 'a@b.c', status: 'active' },
      'conversation-1',
      'en-US',
      response,
    );

    expect(writeSseEvent).toHaveBeenCalledWith(response.raw, {
      event: 'error',
      data: {
        type: 'https://api.lumos.example/problems/forbidden',
        title: 'common.problem_forbidden_title',
        detail: 'common.problem_forbidden_detail',
        code: 'FORBIDDEN',
        retryable: false,
        status: 'client_error',
      },
    });
    expect(endSse).toHaveBeenCalledWith(response.raw, sseRegistry);
  });

  // 准入被拒的路径此前没有任何覆盖：2026-11-28 加了 SSE 并发上限，
  // 控制器改成 `openSse`（被拒时抛 DEPENDENCY_UNAVAILABLE），但测试仍只
  // 断言「正常开流」。这条钉住拒绝路径，避免上限失效时静默回归。
  it('propagates the dependency failure when SSE admission is refused', async () => {
    openSse.mockImplementationOnce(() => {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'dependency',
          code: 'DEPENDENCY_UNAVAILABLE',
          cause: 'sse_user_limit',
        }),
      );
    });

    const response = createMockReply();
    const call = controller.streamMessages(
      { sub: 'u1' } as never,
      { message: 'hi' } as never,
      'en-US',
      response,
    );

    await expect(call).rejects.toMatchObject({
      failure: { code: 'DEPENDENCY_UNAVAILABLE', cause: 'sse_user_limit' },
    });
    // 准入失败发生在写出任何事件之前：不能有半条流留在连接上。
    expect(writeSseEvent).not.toHaveBeenCalled();
    expect(endSse).not.toHaveBeenCalled();
  });
});
