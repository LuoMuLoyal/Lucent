import { Injectable } from '@nestjs/common';

import {
  createDomainFailure,
  errAsync,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { AssistantService } from '../../../assistant/application/use_cases/assistant.js';
import { ChannelBindings } from './bindings.js';

export interface ChannelTurnResult {
  readonly conversationId: string;
  readonly content: string;
}

@Injectable()
export class ChannelTurn {
  constructor(
    private readonly assistant: AssistantService,
    private readonly bindings: ChannelBindings,
  ) {}

  execute(input: {
    userId: string;
    text: string;
    conversationId?: string | null;
    bindingId?: string | null;
    platformConversationId?: string | null;
    language?: string;
  }): ResultAsync<ChannelTurnResult, DomainFailure> {
    const text = input.text.trim();
    if (text.length === 0) {
      return errAsync(
        createDomainFailure({
          kind: 'validation',
          code: 'VALIDATION_FAILED',
          detail: 'text is required',
        }),
      );
    }

    const language = input.language?.trim() || 'zh-CN';
    const dto = {
      messages: [{ role: 'user' as const, content: text }],
      ...(input.conversationId != null && input.conversationId.length > 0
        ? { conversationId: input.conversationId }
        : {}),
    };

    return this.assistant
      .streamMessages(input.userId, dto, language, () => undefined)
      .andThen((view) => {
        const remember =
          input.bindingId != null && input.bindingId.length > 0
            ? this.bindings.rememberConversation({
                bindingId: input.bindingId,
                conversationId: view.conversationId,
                platformConversationId: input.platformConversationId ?? null,
              })
            : okAsync(undefined);

        return remember.map(() => ({
          conversationId: view.conversationId,
          content: view.content,
        }));
      });
  }
}
