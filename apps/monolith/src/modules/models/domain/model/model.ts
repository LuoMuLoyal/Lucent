/**
 * User-owned assistant model entity.
 */
import {
  isModelProtocol,
  parseCapabilities,
  parseThinkingConfig,
  supportsEffort,
  type ModelCapabilities,
  type ModelProtocol,
  type ThinkingConfig,
} from '../shared/model-values.js';
import {
  validateDisplayName,
  type StoredCursor,
  type ValidationResult,
} from '../provider/provider.js';

export const WIRE_MODEL_ID_MAX = 200;

export interface ModelRecord {
  readonly id: string;
  readonly providerId: string;
  readonly userId: string;
  readonly wireModelId: string;
  readonly displayName: string;
  readonly protocol: ModelProtocol;
  readonly capabilities: ModelCapabilities;
  readonly thinking: ThinkingConfig;
  readonly contextWindow: number | null;
  readonly maxOutputTokens: number | null;
  readonly templateModelId: string | null;
  readonly catalogVersion: string | null;
  readonly configVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ModelWrite {
  readonly providerId: string;
  readonly userId: string;
  readonly wireModelId: string;
  readonly displayName: string;
  readonly protocol: ModelProtocol;
  readonly capabilities: ModelCapabilities;
  readonly thinking: ThinkingConfig;
  readonly contextWindow: number | null;
  readonly maxOutputTokens: number | null;
  readonly templateModelId: string | null;
  readonly catalogVersion: string | null;
  readonly templateVersion: string | null;
}

export interface ModelPatch {
  wireModelId?: string | undefined;
  displayName?: string | undefined;
  protocol?: ModelProtocol | undefined;
  capabilities?: ModelCapabilities | undefined;
  thinking?: ThinkingConfig | undefined;
  contextWindow?: number | null | undefined;
  maxOutputTokens?: number | null | undefined;
}

const TOKEN_LIMIT_MAX = 100_000_000;

export function validateWireModelId(raw: string): ValidationResult<string> {
  const value = raw.trim();
  if (value.length === 0 || value.length > WIRE_MODEL_ID_MAX) {
    return { ok: false, reason: 'wire_model_id_invalid' };
  }
  return { ok: true, value };
}

export function validateTokenLimit(
  raw: number | null,
): ValidationResult<number | null> {
  if (raw === null) return { ok: true, value: null };
  if (!Number.isInteger(raw) || raw <= 0 || raw > TOKEN_LIMIT_MAX) {
    return { ok: false, reason: 'token_limit_invalid' };
  }
  return { ok: true, value: raw };
}

export function parseModelCapabilitiesInput(
  value: unknown,
): ValidationResult<ModelCapabilities> {
  const parsed = parseCapabilities(value);
  if (parsed === null) {
    return { ok: false, reason: 'capabilities_invalid' };
  }
  return { ok: true, value: parsed };
}

export function parseModelThinkingInput(
  value: unknown,
): ValidationResult<ThinkingConfig> {
  const parsed = parseThinkingConfig(value);
  if (parsed === null) {
    return { ok: false, reason: 'thinking_config_invalid' };
  }
  return { ok: true, value: parsed };
}

export function validateModelRecord(input: {
  readonly wireModelId: string;
  readonly displayName: string;
  readonly protocol: string;
  readonly capabilities: ModelCapabilities;
  readonly thinking: ThinkingConfig;
  readonly contextWindow: number | null;
  readonly maxOutputTokens: number | null;
}): ValidationResult<{
  readonly wireModelId: string;
  readonly displayName: string;
  readonly protocol: ModelProtocol;
}> {
  const wire = validateWireModelId(input.wireModelId);
  if (!wire.ok) return wire;
  const name = validateDisplayName(input.displayName);
  if (!name.ok) return name;
  if (!isModelProtocol(input.protocol)) {
    return { ok: false, reason: 'protocol_invalid' };
  }
  const context = validateTokenLimit(input.contextWindow);
  if (!context.ok) return context;
  const output = validateTokenLimit(input.maxOutputTokens);
  if (!output.ok) return output;
  if (
    input.contextWindow !== null &&
    input.maxOutputTokens !== null &&
    input.maxOutputTokens > input.contextWindow
  ) {
    return { ok: false, reason: 'max_output_exceeds_context' };
  }
  if (!input.capabilities.input.includes('text')) {
    return { ok: false, reason: 'capabilities_invalid' };
  }
  return {
    ok: true,
    value: {
      wireModelId: wire.value,
      displayName: name.value,
      protocol: input.protocol,
    },
  };
}

export abstract class ModelRepository {
  abstract list(
    userId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ModelRecord[]>;
  abstract listByProvider(
    userId: string,
    providerId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ModelRecord[]>;
  abstract findOwned(userId: string, id: string): Promise<ModelRecord | null>;
  abstract create(input: ModelWrite): Promise<ModelRecord>;
  abstract update(
    userId: string,
    id: string,
    patch: ModelPatch,
  ): Promise<ModelRecord | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
  abstract countByProvider(userId: string, providerId: string): Promise<number>;
  abstract deleteByProvider(
    userId: string,
    providerId: string,
  ): Promise<number>;
}

export { supportsEffort };
