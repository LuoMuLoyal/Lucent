import { Injectable, Logger } from '@nestjs/common';

import { formatDateOnly } from '../../../../common/index.js';
import { INotificationSender } from '../../../notifications/index.js';
import type { TicketOutboundMessage } from '../../domain/model.js';
import { TicketOutbox } from '../ports/ticket-outbox.js';

/**
 * Unified outward channel: Agent Ticket reports → in-app notification.
 * Workers never call notifications themselves.
 */
@Injectable()
export class NotificationTicketOutbox extends TicketOutbox {
  private readonly logger = new Logger(NotificationTicketOutbox.name);

  constructor(private readonly notifications: INotificationSender) {
    super();
  }

  async publish(message: TicketOutboundMessage): Promise<void> {
    const date = formatDateOnly(new Date());
    const scopeKey = `ticket:${message.ticketId}:${message.assignmentId}:${message.kind}`;
    const title = titleFor(message.kind);
    const content = contentFor(message);
    const result = await this.notifications.createOrReplaceScoped(
      message.userId,
      {
        type: 'ai_proactive_suggestion',
        title,
        content,
        action: 'assistant',
        actionPayload: {
          source: 'agent_ticket',
          date,
          ticketId: message.ticketId,
          assignmentId: message.assignmentId,
          kind: message.kind,
        },
      },
      {
        source: 'agent_ticket',
        date,
        scopeKey,
      },
    );
    if (result.isErr()) {
      this.logger.warn(
        `ticket outbox notify failed ticket=${message.ticketId} code=${result.error.code}`,
      );
    }
  }
}

function titleFor(kind: TicketOutboundMessage['kind']): string {
  switch (kind) {
    case 'ready':
      return '任务有进展';
    case 'blocked':
      return '任务需要你看一下';
    case 'failed':
      return '任务未能完成';
    case 'dropped':
      return '任务已放下';
    case 'progress':
      return '任务进行中';
    default:
      return '伴身任务更新';
  }
}

/** User-facing copy; never surface internal reason codes as the sole body. */
function contentFor(message: TicketOutboundMessage): string {
  const summary = message.body['summary'];
  if (typeof summary === 'string' && summary.length > 0) {
    return summary;
  }

  const reason = message.body['reason'];
  if (typeof reason === 'string' && reason.length > 0) {
    return userFacingReason(reason);
  }

  const stub = message.body['stub'];
  if (stub === true) {
    return '已处理这次提醒跟进。';
  }
  return defaultContent(message.kind);
}

function userFacingReason(reason: string): string {
  switch (reason) {
    case 'assignment_stale':
      return '这次跟进超时了，已暂停。你可以在助手里继续问我。';
    case 'repeated_assignment_failure':
      return '这次跟进连续失败，已暂停。你可以在助手里继续问我。';
    case 'worker_unparseable':
    case 'worker_llm_error':
      return '这次跟进没能完成，稍后再试或直接在助手里问我。';
    default:
      // Unknown codes: generic copy, do not echo the raw code.
      return '这次跟进需要你看一下。';
  }
}

function defaultContent(kind: TicketOutboundMessage['kind']): string {
  switch (kind) {
    case 'ready':
      return '有一条主动跟进可以看一下。';
    case 'blocked':
      return '主动跟进已暂停，需要你确认一下。';
    case 'failed':
      return '这次跟进没能完成。';
    case 'dropped':
      return '这条跟进已放下。';
    case 'progress':
      return '跟进仍在进行中。';
    default:
      return '伴身任务有更新。';
  }
}
