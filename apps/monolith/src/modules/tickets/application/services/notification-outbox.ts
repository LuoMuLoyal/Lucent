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

function contentFor(message: TicketOutboundMessage): string {
  const reason = message.body['reason'];
  if (typeof reason === 'string' && reason.length > 0) {
    return reason;
  }
  const summary = message.body['summary'];
  if (typeof summary === 'string' && summary.length > 0) {
    return summary;
  }
  const stub = message.body['stub'];
  if (stub === true) {
    return `Ticket ${message.ticketId} 已处理（控制流确认）。`;
  }
  return `Ticket ${message.ticketId} · ${message.kind}`;
}
