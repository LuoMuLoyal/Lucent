/**
 * Value vocabulary for user-configured assistant models.
 *
 * Pure data and validation only: no Prisma, no HTTP, no Nest.
 */

export const MODEL_PROTOCOLS = [
  'openai-completions',
  'openai-responses',
  'openai-codex-responses',
  'azure-openai-responses',
  'anthropic-messages',
  'google-generative-ai',
  'google-interactions',
  'google-vertex',
  'bedrock-converse-stream',
  'mistral-conversations',
  'pi-messages',
] as const;

export type ModelProtocol = (typeof MODEL_PROTOCOLS)[number];

export const AUTH_METHODS = [
  'none',
  'api_key',
  'oauth',
  'aws_access_key',
  'aws_profile',
  'aws_assume_role',
  'aws_web_identity',
  'aws_instance_identity',
  'gcp_service_account',
  'gcp_adc',
  'gcp_workload_identity',
  'azure_api_key',
  'azure_identity',
  'cloudflare_token',
] as const;

export type ModelAuthMethod = (typeof AUTH_METHODS)[number];

/** Auth methods whose credentials are secret material stored in the vault. */
export const SECRET_AUTH_METHODS: readonly ModelAuthMethod[] = [
  'api_key',
  'oauth',
  'aws_access_key',
  'aws_profile',
  'aws_assume_role',
  'aws_web_identity',
  'aws_instance_identity',
  'gcp_service_account',
  'gcp_adc',
  'gcp_workload_identity',
  'azure_api_key',
  'azure_identity',
  'cloudflare_token',
];

export const CONNECTION_STATUSES = [
  'active',
  'expired',
  'needs_reauth',
  'disconnected',
  'unavailable',
] as const;

export type ModelConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const THINKING_EFFORTS = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

export type ThinkingEffort = (typeof THINKING_EFFORTS)[number];

export const INPUT_MODALITIES = ['text', 'image'] as const;

export type InputModality = (typeof INPUT_MODALITIES)[number];

export const STRUCTURED_OUTPUT_MODES = ['native', 'tools', 'none'] as const;

export type StructuredOutputMode = (typeof STRUCTURED_OUTPUT_MODES)[number];

export interface ModelCapabilities {
  readonly input: readonly InputModality[];
  readonly toolUse: boolean;
  readonly structuredOutput: StructuredOutputMode;
}

export interface ThinkingLevelMapping {
  /** Canonical effort name exposed by the API. */
  readonly effort: ThinkingEffort;
  /**
   * Wire value for protocols whose thinking parameter is a string enum, or
   * null when the effort is not supported by this model.
   */
  readonly wire: string | null;
}

export interface ThinkingConfig {
  readonly supported: boolean;
  readonly defaultEffort: ThinkingEffort | null;
  readonly levels: readonly ThinkingLevelMapping[];
}

export const DEFAULT_CAPABILITIES: ModelCapabilities = {
  input: ['text'],
  toolUse: false,
  structuredOutput: 'none',
};

export const DEFAULT_THINKING: ThinkingConfig = {
  supported: false,
  defaultEffort: null,
  levels: [],
};

export function isModelProtocol(value: string): value is ModelProtocol {
  return (MODEL_PROTOCOLS as readonly string[]).includes(value);
}

export function isModelAuthMethod(value: string): value is ModelAuthMethod {
  return (AUTH_METHODS as readonly string[]).includes(value);
}

export function isConnectionStatus(
  value: string,
): value is ModelConnectionStatus {
  return (CONNECTION_STATUSES as readonly string[]).includes(value);
}

export function isThinkingEffort(value: string): value is ThinkingEffort {
  return (THINKING_EFFORTS as readonly string[]).includes(value);
}

export function isInputModality(value: string): value is InputModality {
  return (INPUT_MODALITIES as readonly string[]).includes(value);
}

export function isStructuredOutputMode(
  value: string,
): value is StructuredOutputMode {
  return (STRUCTURED_OUTPUT_MODES as readonly string[]).includes(value);
}

/**
 * Parses untrusted capability JSON. Returns null when the shape is not a
 * strict capability declaration; callers reject such writes instead of
 * guessing defaults.
 */
export function parseCapabilities(value: unknown): ModelCapabilities | null {
  if (!isRecord(value)) return null;
  const input = value['input'];
  const toolUse = value['toolUse'];
  const structuredOutput = value['structuredOutput'];
  if (!Array.isArray(input) || input.length === 0) return null;
  if (!input.every((item) => typeof item === 'string' && isInputModality(item)))
    return null;
  const uniqueInput = [...new Set(input)];
  if (!uniqueInput.includes('text')) return null;
  if (typeof toolUse !== 'boolean') return null;
  if (
    typeof structuredOutput !== 'string' ||
    !isStructuredOutputMode(structuredOutput)
  )
    return null;
  return {
    input: uniqueInput,
    toolUse,
    structuredOutput,
  };
}

export function parseThinkingConfig(value: unknown): ThinkingConfig | null {
  if (!isRecord(value)) return null;
  const supported = value['supported'];
  const defaultEffort = value['defaultEffort'];
  const levels = value['levels'];
  if (typeof supported !== 'boolean') return null;
  if (defaultEffort !== null && typeof defaultEffort !== 'string') return null;
  if (!Array.isArray(levels)) return null;
  const parsed: ThinkingLevelMapping[] = [];
  const seen = new Set<string>();
  for (const level of levels) {
    if (!isRecord(level)) return null;
    const effort = level['effort'];
    const wire = level['wire'];
    if (typeof effort !== 'string' || !isThinkingEffort(effort)) return null;
    if (seen.has(effort)) return null;
    if (wire !== null && typeof wire !== 'string') return null;
    seen.add(effort);
    parsed.push({ effort, wire });
  }
  if (!supported && parsed.length > 0) return null;
  if (supported && parsed.length === 0) return null;
  if (defaultEffort !== null) {
    if (typeof defaultEffort !== 'string' || !isThinkingEffort(defaultEffort))
      return null;
    if (!parsed.some((level) => level.effort === defaultEffort)) return null;
  }
  return {
    supported,
    defaultEffort: defaultEffort,
    levels: parsed,
  };
}

export function supportsEffort(
  thinking: ThinkingConfig,
  effort: ThinkingEffort | null,
): boolean {
  if (effort === null) return true;
  if (!thinking.supported) return false;
  return thinking.levels.some((level) => level.effort === effort);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Normalizes a base URL; returns null when it is unsafe or malformed. */
export function normalizeBaseUrl(raw: string): string | null {
  const value = raw.trim();
  if (value.length === 0) return null;
  let url: URL;
  try {
    url = new URL(value);
    // eslint-disable-next-line error-handling/no-silent-catch -- malformed URL is a validation result
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username.length > 0 || url.password.length > 0) return null;
  if (url.hash.length > 0) return null;
  if (url.search.length > 0) return null;
  const pathname = url.pathname.replace(/\/+$/u, '');
  return `${url.origin}${pathname}`;
}
