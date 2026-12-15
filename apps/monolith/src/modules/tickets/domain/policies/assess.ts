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
 * Rule assessor — Phase B slow path without a model call.
 *
 * Explicit requests are accepted. Observations are ignored (stay silent)
 * unless a later LLM assessor replaces this. Pure function: no IO.
 */
export function assessWithRules(input: AssessorInput): AssessorOutcome {
  if (input.admission.basis === 'explicit') {
    return { decision: 'accept', reason: 'explicit_request' };
  }
  return { decision: 'ignore', reason: 'observation_silent' };
}
