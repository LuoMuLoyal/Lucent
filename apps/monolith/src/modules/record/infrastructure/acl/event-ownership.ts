import { Injectable } from '@nestjs/common';

import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import { EventsOwnershipService } from '../../../events/index.js';
import { EventOwnership } from '../../application/ports/events.js';

/**
 * Adapts the Health Log context's ownership service to this context's port.
 *
 * The port and the upstream service differ only in method name
 * (`ensureActive` vs `ensureActiveOwnedByUser`) and result value. Translating
 * here rather than widening the port keeps this context's vocabulary its own:
 * if Health Log renames its method again, only this file changes.
 */
@Injectable()
export class EventOwnershipAdapter extends EventOwnership {
  constructor(private readonly upstream: EventsOwnershipService) {
    super();
  }

  ensureActive(
    userId: string,
    eventId: string,
  ): ResultAsync<undefined, DomainFailure> {
    return this.upstream
      .ensureActiveOwnedByUser(userId, eventId)
      .map(() => undefined);
  }
}
