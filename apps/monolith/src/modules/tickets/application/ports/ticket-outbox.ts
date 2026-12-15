import { Injectable } from '@nestjs/common';

import type { TicketOutboundMessage } from '../../domain/model.js';

/**
 * Unified outward channel.
 *
 * All user-visible Ticket updates go through here — Workers never fan out
 * to chat/notify themselves.
 */
@Injectable()
export abstract class TicketOutbox {
  abstract publish(message: TicketOutboundMessage): Promise<void>;
}
