/**
 * ACL adapter: `HealthEventGuard` over the health-events context.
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
import { HealthEventsOwnershipService } from '../../../health-events/index.js';
import { HealthEventGuard } from '../../application/ports/health-event-guard.js';

@Injectable()
export class HealthEventsGuardAdapter extends HealthEventGuard {
  constructor(private readonly ownership: HealthEventsOwnershipService) {
    super();
  }

  ensureActiveOwnedByUser(
    userId: string,
    healthEventId: string,
  ): ResultAsync<void, DomainFailure> {
    return this.ownership
      .ensureActiveOwnedByUser(userId, healthEventId)
      .map(() => undefined);
  }
}
