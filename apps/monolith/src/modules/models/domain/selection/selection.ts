/**
 * Per-user assistant model selection.
 *
 * No row (or a row with modelId null) means "follow the deployment default".
 * reasoningEffort null means "use the selected model's default"; explicit
 * `off` is only valid when the model declares an off level.
 */
import { supportsEffort, type ThinkingEffort } from '../shared/model-values.js';
import type { ModelRecord } from '../model/model.js';
import type { ValidationResult } from '../provider/provider.js';

export interface SelectionRecord {
  readonly userId: string;
  readonly modelId: string | null;
  readonly reasoningEffort: ThinkingEffort | null;
  readonly configVersion: number;
  readonly updatedAt: Date;
}

export interface SelectionWrite {
  readonly modelId: string | null;
  readonly reasoningEffort: ThinkingEffort | null;
}

export function validateSelectionInput(input: {
  readonly modelId: string | null;
  readonly reasoningEffort: string | null;
  readonly model: ModelRecord | null;
}): ValidationResult<SelectionWrite> {
  if (input.modelId === null) {
    if (input.reasoningEffort !== null) {
      return { ok: false, reason: 'reasoning_requires_model' };
    }
    return { ok: true, value: { modelId: null, reasoningEffort: null } };
  }
  if (input.model === null) {
    return { ok: false, reason: 'model_not_owned' };
  }
  const effort = input.reasoningEffort as ThinkingEffort | null;
  if (effort !== null && !supportsEffort(input.model.thinking, effort)) {
    return { ok: false, reason: 'reasoning_effort_unsupported' };
  }
  return {
    ok: true,
    value: { modelId: input.modelId, reasoningEffort: effort },
  };
}

/** Resolves the effective effort for execution, failing when stale. */
export function resolveEffectiveEffort(
  model: ModelRecord,
  selected: ThinkingEffort | null,
):
  | { readonly ok: true; readonly effort: ThinkingEffort | null }
  | { readonly ok: false; readonly reason: string } {
  if (selected !== null) {
    if (!supportsEffort(model.thinking, selected)) {
      return { ok: false, reason: 'reasoning_effort_unsupported' };
    }
    return { ok: true, effort: selected };
  }
  return { ok: true, effort: model.thinking.defaultEffort };
}

export abstract class SelectionRepository {
  abstract findByUser(userId: string): Promise<SelectionRecord | null>;
  abstract upsert(
    userId: string,
    write: SelectionWrite,
  ): Promise<SelectionRecord>;
  abstract clear(userId: string): Promise<void>;
  abstract countByModel(modelId: string): Promise<number>;
}
