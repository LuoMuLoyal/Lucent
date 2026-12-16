import type { EvalDecision } from '../model.js';
import type { GateAdmission } from './gate.js';

export interface AssessorInput {
  readonly admission: Extract<GateAdmission, { admit: true }>;
  readonly payloads: readonly Readonly<Record<string, unknown>>[];
}

export interface AssessorOutcome {
  readonly decision: EvalDecision;
  readonly reason: string;
}

/**
 * Rule assessor — Rule slow path without a model call.
 *
 * Explicit requests are accepted. Reminder-due observations are accepted so
 * zero-LLM deployments can still open a Ticket when Gate admits. Other
 * observations stay silent unless an LLM assessor replaces this.
 * Pure function: no IO.
 */
export function assessWithRules(input: AssessorInput): AssessorOutcome {
  if (input.admission.basis === 'explicit') {
    return { decision: 'accept', reason: 'explicit_request' };
  }
  if (input.payloads.some(isReminderDueObservation)) {
    return { decision: 'accept', reason: 'reminder_due' };
  }
  return { decision: 'ignore', reason: 'observation_silent' };
}

function isReminderDueObservation(
  payload: Readonly<Record<string, unknown>>,
): boolean {
  const kind = payload['kind'];
  const reminderId = payload['reminderId'];
  return (
    (kind === 'observation' || kind === '' || kind == null) &&
    typeof reminderId === 'string' &&
    reminderId.length > 0
  );
}
