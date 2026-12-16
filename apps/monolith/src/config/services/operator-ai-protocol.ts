/**
 * Operator-role AI wire protocol selection.
 *
 * `AI_PROVIDER` historically only accepted `openai-compatible`. User models
 * already pick from {@link MODEL_PROTOCOLS}; operator roles now share that
 * vocabulary. `openai-compatible` remains a documented alias for
 * `openai-completions` so existing .env / presets keep working.
 */

import {
  MODEL_PROTOCOLS,
  isModelProtocol,
  type ModelProtocol,
} from '../../modules/models/domain/shared/model-values.js';

/** Legacy alias still accepted in env / catalog / presets. */
export const OPERATOR_AI_COMPAT_ALIAS = 'openai-compatible' as const;

/**
 * Allowed `AI_PROVIDER` values: empty (off), the legacy alias, or any
 * Semantica/pi-ai wire protocol from the user-model vocabulary.
 */
export const OPERATOR_AI_PROVIDER_CHOICES = [
  '',
  OPERATOR_AI_COMPAT_ALIAS,
  ...MODEL_PROTOCOLS,
] as const;

export type OperatorAiProviderChoice =
  (typeof OPERATOR_AI_PROVIDER_CHOICES)[number];

/**
 * Map an `AI_PROVIDER` env value to the pi-ai wire protocol, or `null` when
 * AI is off / unrecognized.
 */
export function resolveOperatorProtocol(
  provider: string | null | undefined,
): ModelProtocol | null {
  const value = provider?.trim() ?? '';
  if (value.length === 0) {
    return null;
  }
  if (value === OPERATOR_AI_COMPAT_ALIAS) {
    return 'openai-completions';
  }
  if (isModelProtocol(value)) {
    return value;
  }
  return null;
}

/** Whether operator AI is enabled (a resolvable protocol is selected). */
export function isOperatorAiEnabled(
  provider: string | null | undefined,
): boolean {
  return resolveOperatorProtocol(provider) != null;
}
