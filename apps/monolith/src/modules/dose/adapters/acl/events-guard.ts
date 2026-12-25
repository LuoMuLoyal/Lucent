/**
 * ACL adapter: `EventGuard` over the events context.
 *
 * The owning service returns the events context's `ResultAsync` directly, so
 * this adapter only narrows the value to `void`; the 404/403 failure the events
 * context decided is preserved verbatim.
 */

import { Injectable } from '@nestjs/common';

import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import { EventsOwnershipService } from '../../../events/index.js';
import { EventGuard } from '../../application/ports/event-guard.js';

@Injectable()
export class EventsGuardAdapter extends EventGuard {
  constructor(private readonly ownership: EventsOwnershipService) {
    super();
  }

  ensureActiveOwnedByUser(
    userId: string,
    eventId: string,
  ): ResultAsync<void, DomainFailure> {
    return this.ownership
      .ensureActiveOwnedByUser(userId, eventId)
      .map(() => undefined);
  }
}
