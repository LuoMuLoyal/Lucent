import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../../prisma/index.js';
import {
  DEFAULT_GATE_POLICY,
  type GatePolicy,
} from '../../domain/policies/gate.js';
import { DispatchPolicyReader } from '../../application/ports/policy-reader.js';

const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/**
 * Maps per-user notification preferences → GatePolicy.
 * Reads `notification_preferences` via Prisma (not NotificationModule) to
 * avoid Assistant → Reminder → Tickets → Notification → Reports cycles.
 * Missing / failed preference reads fall back to {@link DEFAULT_GATE_POLICY}.
 */
@Injectable()
export class SettingsDispatchPolicyReader extends DispatchPolicyReader {
  private readonly logger = new Logger(SettingsDispatchPolicyReader.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async forUser(userId: string): Promise<GatePolicy> {
    try {
      const prefs = await this.prisma.orm.UserNotificationSettings.where({
        userId,
      })
        .select(
          'isProactiveAssistantEnabled',
          'isDndEnabled',
          'dndStartMinutes',
          'dndEndMinutes',
        )
        .first();
      if (prefs == null) {
        return DEFAULT_GATE_POLICY;
      }
      const quiet = quietHoursFromDnd(prefs);
      return {
        proactiveEnabled: prefs.isProactiveAssistantEnabled,
        quietStartHour: quiet.start,
        quietEndHour: quiet.end,
        cooldownMs: DEFAULT_GATE_POLICY.cooldownMs,
      };
    } catch (error: unknown) {
      this.logger.warn(
        `Gate policy lookup failed for user ${userId}; using defaults: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return DEFAULT_GATE_POLICY;
    }
  }
}

function quietHoursFromDnd(prefs: {
  readonly isDndEnabled: boolean;
  readonly dndStartMinutes: number | null;
  readonly dndEndMinutes: number | null;
}): { start: number | null; end: number | null } {
  if (
    !prefs.isDndEnabled ||
    prefs.dndStartMinutes == null ||
    prefs.dndEndMinutes == null
  ) {
    return { start: null, end: null };
  }
  return {
    start: minutesToQuietHour(prefs.dndStartMinutes, 'start'),
    end: minutesToQuietHour(prefs.dndEndMinutes, 'end'),
  };
}

/** Gate quiet hours are whole hours; start floors, end ceils (exclusive). */
function minutesToQuietHour(minutes: number, bound: 'start' | 'end'): number {
  if (bound === 'start') {
    return Math.floor(minutes / MINUTES_PER_HOUR) % HOURS_PER_DAY;
  }
  if (minutes % MINUTES_PER_HOUR === 0) {
    return (minutes / MINUTES_PER_HOUR) % HOURS_PER_DAY;
  }
  return Math.ceil(minutes / MINUTES_PER_HOUR) % HOURS_PER_DAY;
}
