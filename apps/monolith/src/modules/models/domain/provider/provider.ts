/**
 * User-owned assistant model provider aggregate.
 *
 * A provider is the user's configuration of one connection target: either an
 * instantiated built-in template (templateKey set) or a fully custom gateway
 * (templateKey null). Template defaults are only used at creation time; the
 * saved values below are authoritative afterwards.
 */
import {
  isModelProtocol,
  isRecord,
  normalizeBaseUrl,
  type ModelProtocol,
} from '../shared/model-values.js';

export interface ProviderConfig {
  readonly region?: string;
  readonly project?: string;
  readonly location?: string;
  readonly accountId?: string;
  readonly gatewayId?: string;
  readonly roleArn?: string;
  readonly externalId?: string;
  readonly tenantId?: string;
  readonly resourceEndpoint?: string;
  readonly deploymentMap?: Readonly<Record<string, string>>;
  readonly apiVersion?: string;
  readonly organization?: string;
  readonly profile?: string;
  readonly issuer?: string;
  readonly audience?: string;
}

export const PROVIDER_CONFIG_KEYS = [
  'region',
  'project',
  'location',
  'accountId',
  'gatewayId',
  'roleArn',
  'externalId',
  'tenantId',
  'resourceEndpoint',
  'deploymentMap',
  'apiVersion',
  'organization',
  'profile',
  'issuer',
  'audience',
] as const;

const PROVIDER_CONFIG_VALUE_MAX = 512;
const DEPLOYMENT_MAP_MAX = 200;

export function parseProviderConfig(value: unknown): ProviderConfig | null {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!(PROVIDER_CONFIG_KEYS as readonly string[]).includes(key)) {
      return null;
    }
    if (key === 'deploymentMap') {
      if (!isRecord(raw)) return null;
      const entries = Object.entries(raw);
      if (entries.length > DEPLOYMENT_MAP_MAX) return null;
      const map: Record<string, string> = {};
      for (const [modelId, deployment] of entries) {
        if (
          modelId.length === 0 ||
          modelId.length > 200 ||
          typeof deployment !== 'string' ||
          deployment.length === 0 ||
          deployment.length > 200
        ) {
          return null;
        }
        map[modelId] = deployment;
      }
      out[key] = map;
      continue;
    }
    if (
      typeof raw !== 'string' ||
      raw.trim().length === 0 ||
      raw.length > PROVIDER_CONFIG_VALUE_MAX
    ) {
      return null;
    }
    out[key] = raw.trim();
  }
  return out;
}

export interface ProviderRecord {
  readonly id: string;
  readonly userId: string;
  readonly templateKey: string | null;
  readonly templateVersion: string | null;
  readonly displayName: string;
  readonly protocol: ModelProtocol | null;
  readonly baseUrl: string | null;
  readonly config: ProviderConfig;
  readonly credentialHeaderNames: readonly string[];
  readonly configVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ProviderWrite {
  readonly userId: string;
  readonly templateKey: string | null;
  readonly templateVersion: string | null;
  readonly displayName: string;
  readonly protocol: ModelProtocol | null;
  readonly baseUrl: string | null;
  readonly config: ProviderConfig;
  readonly credentialHeaderNames: readonly string[];
}

export interface ProviderPatch {
  displayName?: string | undefined;
  protocol?: ModelProtocol | null | undefined;
  baseUrl?: string | null | undefined;
  config?: ProviderConfig | undefined;
  credentialHeaderNames?: readonly string[] | undefined;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

const DISPLAY_NAME_MAX = 120;
const TEMPLATE_KEY_MAX = 80;

export function validateDisplayName(raw: string): ValidationResult<string> {
  const value = raw.trim();
  if (value.length === 0 || value.length > DISPLAY_NAME_MAX) {
    return { ok: false, reason: 'display_name_invalid' };
  }
  return { ok: true, value };
}

export function validateTemplateKey(
  raw: string | null,
): ValidationResult<string | null> {
  if (raw === null) return { ok: true, value: null };
  const value = raw.trim();
  if (
    value.length === 0 ||
    value.length > TEMPLATE_KEY_MAX ||
    !/^[a-z0-9][a-z0-9-]*$/u.test(value)
  ) {
    return { ok: false, reason: 'template_key_invalid' };
  }
  return { ok: true, value };
}

export function validateProviderTarget(input: {
  readonly templateKey: string | null;
  readonly protocol: string | null;
  readonly baseUrl: string | null;
}): ValidationResult<{
  readonly protocol: ModelProtocol | null;
  readonly baseUrl: string | null;
}> {
  if (input.templateKey === null) {
    if (input.protocol === null || !isModelProtocol(input.protocol)) {
      return { ok: false, reason: 'custom_protocol_required' };
    }
    if (input.baseUrl === null) {
      return { ok: false, reason: 'base_url_required' };
    }
    const normalized = normalizeBaseUrl(input.baseUrl);
    if (normalized === null) {
      return { ok: false, reason: 'base_url_invalid' };
    }
    return {
      ok: true,
      value: { protocol: input.protocol, baseUrl: normalized },
    };
  }
  if (input.protocol !== null && !isModelProtocol(input.protocol)) {
    return { ok: false, reason: 'protocol_invalid' };
  }
  if (input.baseUrl === null) {
    return { ok: true, value: { protocol: input.protocol, baseUrl: null } };
  }
  const normalized = normalizeBaseUrl(input.baseUrl);
  if (normalized === null) {
    return { ok: false, reason: 'base_url_invalid' };
  }
  return {
    ok: true,
    value: { protocol: input.protocol, baseUrl: normalized },
  };
}

/** Stable ordering + cursor page contract shared by list endpoints. */
export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface StoredCursor {
  readonly createdAt: string;
  readonly id: string;
}

export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return `${row.createdAt.toISOString()}|${row.id}`;
}

export function decodeCursor(
  raw: string | null | undefined,
): StoredCursor | null {
  if (raw == null || raw.length === 0) return null;
  const separator = raw.indexOf('|');
  if (separator <= 0) return null;
  const createdAt = raw.slice(0, separator);
  const id = raw.slice(separator + 1);
  if (createdAt.length === 0 || id.length === 0) return null;
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return { createdAt: parsed.toISOString(), id };
}

export function splitPage<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (row: T) => { createdAt: Date; id: string },
): Page<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last != null ? encodeCursor(cursorOf(last)) : null,
  };
}
