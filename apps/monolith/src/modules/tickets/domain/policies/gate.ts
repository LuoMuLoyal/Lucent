import type { MandateVia } from '../model.js';

/** Per-user gate knobs. Defaults keep proactive silent until settings exist. */
export interface GatePolicy {
  readonly proactiveEnabled: boolean;
  /** Inclusive start hour (0–23) in the user's local time; null = no quiet hours. */
  readonly quietStartHour: number | null;
  /** Exclusive end hour (0–23); wraps past midnight when end <= start. */
  readonly quietEndHour: number | null;
  /** Suppress a new accept on the same thread within this window. */
  readonly cooldownMs: number;
}

export const DEFAULT_GATE_POLICY: GatePolicy = {
  proactiveEnabled: false,
  quietStartHour: null,
  quietEndHour: null,
  cooldownMs: 6 * 60 * 60 * 1000,
};

export type GateAdmission =
  | {
      readonly admit: true;
      readonly via: MandateVia;
      readonly basis: 'explicit' | 'observation';
    }
  | { readonly admit: false; readonly reason: string };

/**
 * Fast-path gate: deterministic, no model, no IO.
 *
 * - `payload.kind === 'explicit_request'` → admit (addressed).
 * - observations require `proactiveEnabled`.
 * - quiet hours and cooldown filter otherwise-admitted work.
 */
export function gateTrigger(input: {
  readonly policy: GatePolicy;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly localHour: number | null;
  readonly threadAcceptedRecently: boolean;
}): GateAdmission {
  const kindRaw = input.payload['kind'];
  const kind = typeof kindRaw === 'string' ? kindRaw : '';

  if (kind === 'explicit_request') {
    return finishAdmission(input, {
      admit: true,
      via: 'addressed',
      basis: 'explicit',
    });
  }

  if (!input.policy.proactiveEnabled) {
    return { admit: false, reason: 'proactive_disabled' };
  }

  if (kind === 'observation' || kind === '') {
    return finishAdmission(input, {
      admit: true,
      via: 'admission',
      basis: 'observation',
    });
  }

  return { admit: false, reason: 'unknown_kind' };
}

function finishAdmission(
  input: {
    readonly policy: GatePolicy;
    readonly localHour: number | null;
    readonly threadAcceptedRecently: boolean;
  },
  admission: Extract<GateAdmission, { admit: true }>,
): GateAdmission {
  if (input.threadAcceptedRecently) {
    return { admit: false, reason: 'cooldown' };
  }
  if (
    input.localHour != null &&
    inQuietHours(
      input.localHour,
      input.policy.quietStartHour,
      input.policy.quietEndHour,
    )
  ) {
    return { admit: false, reason: 'quiet_hours' };
  }
  return admission;
}

export function inQuietHours(
  hour: number,
  start: number | null,
  end: number | null,
): boolean {
  if (start == null || end == null) {
    return false;
  }
  if (start === end) {
    return true;
  }
  if (start < end) {
    return hour >= start && hour < end;
  }
  return hour >= start || hour < end;
}

export type FollowupAdmission =
  { readonly admit: true } | { readonly admit: false; readonly reason: string };

/**
 * Disturbance filter for subscription-routed Triggers.
 * Skips Assessor / cooldown; still honors proactive kill-switch and quiet hours.
 */
export function gateFollowup(input: {
  readonly policy: GatePolicy;
  readonly localHour: number | null;
}): FollowupAdmission {
  if (!input.policy.proactiveEnabled) {
    return { admit: false, reason: 'proactive_disabled' };
  }
  if (
    input.localHour != null &&
    inQuietHours(
      input.localHour,
      input.policy.quietStartHour,
      input.policy.quietEndHour,
    )
  ) {
    return { admit: false, reason: 'quiet_hours' };
  }
  return { admit: true };
}
