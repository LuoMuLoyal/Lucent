import { Injectable, Logger } from '@nestjs/common';

import type { TicketOutboundMessage } from '../../domain/model.js';
import { TicketOutbox } from '../ports/ticket-outbox.js';

/**
 * Dev/default Outbox: log only. Later adapters: in-app notify / SSE / chat.
 */
@Injectable()
export class LoggingTicketOutbox extends TicketOutbox {
  private readonly logger = new Logger(LoggingTicketOutbox.name);

  publish(message: TicketOutboundMessage): Promise<void> {
    this.logger.log(
      `ticket outbox kind=${message.kind} ticket=${message.ticketId} assignment=${message.assignmentId}`,
    );
    return Promise.resolve();
  }
}
