/**
 * Prisma implementation of `ConversationRepositoryPort`
 * (`domain/conversation/conversations.ts`, ADR-0024 §4).
 *
 * ## What moved out of the old `repositories/conversation.repository.ts`
 *
 * - The **Result plumbing is gone**. The old port returned
 *   `ResultAsync<T, DomainFailure>` from every write and the application layer
 *   unwrapped it. The aggregate now decides what is legal *before* anything is
 *   written, so the only failures left are "the row is gone" and "the database
 *   refused" — exceptions, which belong to the transport boundary.
 * - The **message ordering is not decided here**. `planTurn` hands over
 *   timestamps that already strictly increase and this file writes them
 *   verbatim; two places assigning `createdAt` is how the ordering drifted in the
 *   first place.
 *
 * Everything else — the `createdAt asc` include, the soft-delete predicate, the
 * activation transaction, the regeneration idempotency window — is preserved
 * behaviour.
 */

import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import {
  PrismaService,
  toJsonValue,
  toJsonValueOrNull,
} from '../../../../prisma/index.js';
import {
  AssistantConversationStatus,
  type AssistantConversation,
  type AssistantMessage,
} from '../../../../common/contracts/prisma.js';
import {
  orderMessages,
  type AppendedMessage,
  type Conversation,
  type ConversationState,
  type ConversationTurn,
  type StoredConversationMessage,
} from '../../domain/conversation/conversation.js';
import {
  readAttachmentIds,
  readGeneratedBy,
  readUsedTools,
} from '../../domain/conversation/message.js';
import {
  REGENERATION_IDEMPOTENCY_WINDOW_MS,
  type ConversationRepositoryPort,
  type ConversationSummary,
} from '../../domain/conversation/conversations.js';

type ConversationRow = AssistantConversation & {
  messages: AssistantMessage[];
};

const TRANSACTION_OPTIONS = { timeout: 10000 } as const;

function toStoredMessage(row: AssistantMessage): StoredConversationMessage {
  return {
    id: row.id,
    // The column is an enum on the database side; anything else is rejected on
    // write, so this narrowing states a fact rather than guessing one.
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: row.content,
    usedTools: readUsedTools(row.usedTools),
    attachmentIds: readAttachmentIds(row.attachmentIds),
    generatedBy: readGeneratedBy(row.generatedBy),
    createdAt: row.createdAt,
  };
}

function toState(row: ConversationRow): ConversationState {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    status: row.status,
    // Repairs rows written before the ordering rule existed.
    messages: orderMessages(row.messages.map(toStoredMessage)),
    lastMessageAt: row.lastMessageAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class PrismaConversations implements ConversationRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  private withMessages() {
    return this.prisma.orm.AssistantConversation.include(
      'messages',
      (messages) => messages.orderBy((message) => message.createdAt.asc()),
    );
  }

  async find(
    userId: string,
    conversationId: string,
  ): Promise<ConversationState | null> {
    const row = await this.withMessages()
      .where({ id: conversationId, userId })
      .where((conversation) =>
        conversation.status.neq(AssistantConversationStatus.deleted),
      )
      .first();
    return row == null ? null : toState(row);
  }

  async findActive(userId: string): Promise<ConversationState | null> {
    const row = await this.withMessages()
      .where({ userId, status: AssistantConversationStatus.active })
      .orderBy([
        (conversation) => conversation.lastMessageAt.desc({ nulls: 'last' }),
        (conversation) => conversation.updatedAt.desc(),
        (conversation) => conversation.createdAt.desc(),
      ])
      .first();
    return row == null ? null : toState(row);
  }

  async create(input: {
    id: string;
    userId: string;
    title: string | null;
  }): Promise<ConversationState> {
    const row = await this.prisma.orm.AssistantConversation.create({
      id: input.id,
      userId: input.userId,
      title: input.title,
    });
    return toState({ ...row, messages: [] });
  }

  async save(conversation: Conversation): Promise<ConversationState> {
    const state = conversation.snapshot();
    const row = await this.prisma.orm.AssistantConversation.where({
      id: state.id,
      userId: state.userId,
    }).updateFirst({
      title: state.title,
      status: state.status,
      ...(state.lastMessageAt != null
        ? { lastMessageAt: state.lastMessageAt }
        : {}),
    });
    if (row == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'internal',
          code: 'INTERNAL_ERROR',
          detail: `Assistant conversation ${state.id} disappeared before it was saved.`,
        }),
      );
    }
    return {
      ...row,
      messages: orderMessages(state.messages),
    };
  }

  async activate(userId: string, conversationId: string): Promise<void> {
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.AssistantConversation.where({
        userId,
        status: AssistantConversationStatus.active,
      })
        .where((conversation) => conversation.id.neq(conversationId))
        .updateAndCount({ status: AssistantConversationStatus.archived });
      const activated = await tx.orm.public.AssistantConversation.where({
        id: conversationId,
        userId,
      }).updateAndCount({ status: AssistantConversationStatus.active });
      if (activated === 0) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
            detail: `Assistant conversation ${conversationId} is missing or not owned by the user.`,
          }),
        );
      }
    }, TRANSACTION_OPTIONS);
  }

  async appendTurn(turn: ConversationTurn): Promise<ConversationState> {
    await this.prisma.db.transaction(async (tx) => {
      // One insert per message, in order: the aggregate assigned the timestamps,
      // and they must be written verbatim for the ordering rule to hold.
      for (const message of turn.messages) {
        await tx.orm.public.AssistantMessage.create({
          conversationId: turn.conversationId,
          userId: turn.userId,
          role: message.role,
          content: message.content,
          usedTools: toJsonValue(message.usedTools),
          attachmentIds: [...message.attachmentIds],
          generatedBy: toJsonValueOrNull(message.generatedBy),
          createdAt: message.createdAt,
        });
      }
      const updated = await tx.orm.public.AssistantConversation.where({
        id: turn.conversationId,
        userId: turn.userId,
      }).updateAndCount({
        title: turn.title,
        lastMessageAt: turn.assistantAt,
      });
      if (updated === 0) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
            detail: `Assistant conversation ${turn.conversationId} disappeared before the turn was saved.`,
          }),
        );
      }
    }, TRANSACTION_OPTIONS);

    return this.requireById(turn.userId, turn.conversationId);
  }

  async appendAssistantMessage(
    userId: string,
    conversationId: string,
    message: AppendedMessage,
  ): Promise<ConversationState> {
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.AssistantMessage.create({
        conversationId,
        userId,
        role: message.role,
        content: message.content,
        usedTools: toJsonValue(message.usedTools),
        attachmentIds: [...message.attachmentIds],
        generatedBy: toJsonValueOrNull(message.generatedBy),
        createdAt: message.createdAt,
      });
      const updated = await tx.orm.public.AssistantConversation.where({
        id: conversationId,
        userId,
      }).updateAndCount({
        lastMessageAt: message.createdAt,
      });
      if (updated === 0) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
            detail: `Assistant conversation ${conversationId} disappeared before the message was saved.`,
          }),
        );
      }
    }, TRANSACTION_OPTIONS);

    return this.requireById(userId, conversationId);
  }

  async listRecent(
    userId: string,
    limit: number,
  ): Promise<ConversationSummary[]> {
    const rows = await this.prisma.orm.AssistantConversation.where({ userId })
      .where((conversation) =>
        conversation.status.neq(AssistantConversationStatus.deleted),
      )
      .select(
        'id',
        'title',
        'status',
        'lastMessageAt',
        'createdAt',
        'updatedAt',
      )
      .orderBy([
        (conversation) => conversation.lastMessageAt.desc({ nulls: 'last' }),
        (conversation) => conversation.updatedAt.desc(),
        (conversation) => conversation.createdAt.desc(),
      ])
      .limit(limit)
      .all();
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async findRecentRegeneration(
    conversationId: string,
    sourceMessageId: string,
  ): Promise<{ id: string; createdAt: Date } | null> {
    const since = new Date(Date.now() - REGENERATION_IDEMPOTENCY_WINDOW_MS);
    return this.prisma.orm.AssistantRegeneration.where({
      conversationId,
      sourceMessageId,
    })
      .where((regeneration) => regeneration.createdAt.gte(since))
      .select('id', 'createdAt')
      .orderBy((regeneration) => regeneration.createdAt.desc())
      .first();
  }

  async createRegeneration(input: {
    conversationId: string;
    userId: string;
    sourceMessageId: string;
    checkpointId: string;
  }): Promise<{ id: string }> {
    return this.prisma.orm.AssistantRegeneration.select('id').create(input);
  }

  private async requireById(
    userId: string,
    conversationId: string,
  ): Promise<ConversationState> {
    const state = await this.find(userId, conversationId);
    if (state == null) {
      // eslint-disable-next-line error-handling/no-bare-throw-error -- a runtime anomaly surfaced to the SSE problem mapper unchanged
      throw new Error(
        `Assistant conversation ${conversationId} disappeared after it was written.`,
      );
    }
    return state;
  }
}
