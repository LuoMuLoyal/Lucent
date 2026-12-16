/**
 * One credential-bearing connection owned by a provider.
 *
 * A provider can hold several connections (personal/work accounts, different
 * cloud identities). Secret material never lives on this entity; it is sealed
 * in the credential vault keyed by connection id. This record only carries
 * non-secret configuration and metadata safe to return to the client.
 */
import {
  isConnectionStatus,
  isModelAuthMethod,
  isRecord,
  type ModelAuthMethod,
  type ModelConnectionStatus,
} from '../shared/model-values.js';
import type { StoredCursor, ValidationResult } from '../provider/provider.js';

const CLOUD_CONFIG_KEYS = [
  'region',
  'project',
  'location',
  'accountId',
  'gatewayId',
  'roleArn',
  'externalId',
  'sessionName',
  'audience',
  'issuer',
  'workspaceId',
  'tenantId',
  'resourceEndpoint',
] as const;

const CLOUD_CONFIG_VALUE_MAX = 1024;

export interface CloudConnectionConfig {
  readonly region?: string;
  readonly project?: string;
  readonly location?: string;
  readonly accountId?: string;
  readonly gatewayId?: string;
  readonly roleArn?: string;
  readonly externalId?: string;
  readonly sessionName?: string;
  readonly audience?: string;
  readonly issuer?: string;
  readonly workspaceId?: string;
  readonly tenantId?: string;
  readonly resourceEndpoint?: string;
}

export function parseCloudConfig(value: unknown): CloudConnectionConfig | null {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!(CLOUD_CONFIG_KEYS as readonly string[]).includes(key)) return null;
    if (
      typeof raw !== 'string' ||
      raw.trim().length === 0 ||
      raw.length > CLOUD_CONFIG_VALUE_MAX
    ) {
      return null;
    }
    out[key] = raw.trim();
  }
  return out;
}

export interface ConnectionRecord {
  readonly id: string;
  readonly providerId: string;
  readonly userId: string;
  readonly displayName: string;
  readonly authMethod: ModelAuthMethod;
  readonly status: ModelConnectionStatus;
  /** Null means this connection may serve every model of the provider. */
  readonly modelAllowList: readonly string[] | null;
  readonly cloudConfig: CloudConnectionConfig;
  readonly identitySummary: string | null;
  readonly credentialVersion: number;
  readonly expiresAt: Date | null;
  readonly lastVerifiedAt: Date | null;
  readonly disconnectedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ConnectionWrite {
  readonly providerId: string;
  readonly userId: string;
  readonly displayName: string;
  readonly authMethod: ModelAuthMethod;
  readonly status: ModelConnectionStatus;
  readonly modelAllowList: readonly string[] | null;
  readonly cloudConfig: CloudConnectionConfig;
  readonly identitySummary: string | null;
  readonly expiresAt: Date | null;
  readonly disconnectedAt: Date | null;
}

export interface ConnectionPatch {
  displayName?: string | undefined;
  authMethod?: ModelAuthMethod | undefined;
  status?: ModelConnectionStatus | undefined;
  modelAllowList?: readonly string[] | null | undefined;
  cloudConfig?: CloudConnectionConfig | undefined;
  identitySummary?: string | null | undefined;
  expiresAt?: Date | null | undefined;
  lastVerifiedAt?: Date | null | undefined;
  disconnectedAt?: Date | null | undefined;
  credentialVersion?: number | undefined;
}

export function validateConnectionDisplayName(
  raw: string,
): ValidationResult<string> {
  const value = raw.trim();
  if (value.length === 0 || value.length > 120) {
    return { ok: false, reason: 'display_name_invalid' };
  }
  return { ok: true, value };
}

export function validateAuthMethod(
  raw: string,
): ValidationResult<ModelAuthMethod> {
  if (!isModelAuthMethod(raw)) {
    return { ok: false, reason: 'auth_method_invalid' };
  }
  return { ok: true, value: raw };
}

export function validateConnectionStatus(
  raw: string,
): ValidationResult<ModelConnectionStatus> {
  if (!isConnectionStatus(raw)) {
    return { ok: false, reason: 'connection_status_invalid' };
  }
  return { ok: true, value: raw };
}

/** Cloud / protocol auth methods that cannot execute without user input. */
export function requiresCredentialPayload(method: ModelAuthMethod): boolean {
  return method !== 'none';
}

export abstract class ConnectionRepository {
  abstract list(
    userId: string,
    providerId: string | null,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ConnectionRecord[]>;
  abstract findOwned(
    userId: string,
    id: string,
  ): Promise<ConnectionRecord | null>;
  abstract create(input: ConnectionWrite): Promise<ConnectionRecord>;
  abstract update(
    userId: string,
    id: string,
    patch: ConnectionPatch,
  ): Promise<ConnectionRecord | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
  abstract listByProvider(
    userId: string,
    providerId: string,
  ): Promise<ConnectionRecord[]>;
  abstract countByProvider(userId: string, providerId: string): Promise<number>;
  abstract updateCredentialState(
    id: string,
    patch: {
      status?: ModelConnectionStatus;
      expiresAt?: Date | null;
      lastVerifiedAt?: Date | null;
      disconnectedAt?: Date | null;
      identitySummary?: string | null;
      credentialVersion?: number;
    },
  ): Promise<ConnectionRecord | null>;
}
