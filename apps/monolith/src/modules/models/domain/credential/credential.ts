/**
 * Sealed credential record. Plaintext only exists while an application use
 * case is sealing or opening it for one call; repositories and HTTP views
 * deal in the sealed bytes and non-secret metadata below.
 */

export type CredentialPayloadKind =
  | 'api_key'
  | 'oauth_tokens'
  | 'cloud_credentials'
  | 'service_account'
  | 'workload_identity';

export interface SealedBox {
  readonly cipher: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
}

/**
 * Decrypted payload shape. Every field is optional because the payload kind
 * determines which entries are present; unknown fields are rejected when the
 * vault parses a decrypted payload.
 */
export interface CredentialPayload {
  readonly apiKey?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly accessToken?: string;
  readonly refreshToken?: string;
  readonly tokenType?: string;
  readonly idToken?: string;
  readonly clientId?: string;
  readonly clientSecret?: string;
  readonly accessKeyId?: string;
  readonly secretAccessKey?: string;
  readonly sessionToken?: string;
  readonly serviceAccountJson?: string;
  readonly privateKeyId?: string;
  readonly profileName?: string;
  readonly roleArn?: string;
  readonly externalId?: string;
  readonly webIdentityToken?: string;
  readonly federationToken?: string;
  readonly subjectToken?: string;
  readonly tenantId?: string;
  readonly clientAssertion?: string;
  readonly expiresAt?: number;
  readonly sourceAccessKeyId?: string;
  readonly sourceSecretAccessKey?: string;
  readonly sourceSessionToken?: string;
  readonly sourceRefreshToken?: string;
  readonly sourceClientId?: string;
  readonly sourceClientSecret?: string;
}

const PAYLOAD_ALLOWED_KEYS = new Set([
  'apiKey',
  'headers',
  'accessToken',
  'refreshToken',
  'tokenType',
  'idToken',
  'clientId',
  'clientSecret',
  'accessKeyId',
  'secretAccessKey',
  'sessionToken',
  'serviceAccountJson',
  'privateKeyId',
  'profileName',
  'roleArn',
  'externalId',
  'webIdentityToken',
  'federationToken',
  'subjectToken',
  'tenantId',
  'clientAssertion',
  'expiresAt',
  'sourceAccessKeyId',
  'sourceSecretAccessKey',
  'sourceSessionToken',
  'sourceRefreshToken',
  'sourceClientId',
  'sourceClientSecret',
]);

export function parseCredentialPayload(
  value: unknown,
): CredentialPayload | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!PAYLOAD_ALLOWED_KEYS.has(key)) return null;
  }
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(record)) {
    if (key === 'headers') {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return null;
      const headers: Record<string, string> = {};
      for (const [name, headerValue] of Object.entries(
        raw as Record<string, unknown>,
      )) {
        if (typeof headerValue !== 'string') return null;
        if (name.length === 0 || name.length > 128) return null;
        if (headerValue.length > 8192) return null;
        headers[name] = headerValue;
      }
      out['headers'] = headers;
      continue;
    }
    if (key === 'expiresAt') {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
      out[key] = raw;
      continue;
    }
    if (typeof raw !== 'string' || raw.length > 256 * 1024) return null;
    out[key] = raw;
  }
  return out;
}

export interface CredentialRecord {
  readonly connectionId: string;
  readonly userId: string;
  readonly sealed: SealedBox;
  readonly kind: CredentialPayloadKind;
  readonly tokenType: string | null;
  readonly scopes: readonly string[];
  readonly keyVersion: number;
  readonly version: number;
  readonly expiresAt: Date | null;
  readonly refreshedAt: Date | null;
  readonly revokedAt: Date | null;
  readonly updatedAt: Date;
}

export interface CredentialWrite {
  readonly connectionId: string;
  readonly userId: string;
  readonly sealed: SealedBox;
  readonly kind: CredentialPayloadKind;
  readonly tokenType: string | null;
  readonly scopes: readonly string[];
  readonly keyVersion: number;
  readonly expiresAt: Date | null;
  readonly refreshedAt: Date | null;
}

export interface CredentialRefreshLease {
  readonly connectionId: string;
  readonly expectedVersion: number;
  readonly leaseToken: string;
  readonly acquiredAt: Date;
}

export abstract class CredentialRepository {
  abstract readByConnection(
    userId: string,
    connectionId: string,
  ): Promise<CredentialRecord | null>;
  abstract upsert(input: CredentialWrite): Promise<CredentialRecord>;
  abstract delete(userId: string, connectionId: string): Promise<boolean>;
  abstract revoke(userId: string, connectionId: string): Promise<boolean>;
  /**
   * Takes a cross-process refresh lease by conditionally updating a row at
   * the expected version. Returns null when another worker already holds or
   * advanced it.
   */
  abstract acquireRefreshLease(
    userId: string,
    connectionId: string,
    lease: CredentialRefreshLease,
    leaseMs: number,
  ): Promise<CredentialRecord | null>;
  abstract releaseRefreshLease(
    userId: string,
    connectionId: string,
    leaseToken: string,
  ): Promise<void>;
  abstract replaceIfVersion(
    userId: string,
    connectionId: string,
    expectedVersion: number,
    input: CredentialWrite,
  ): Promise<CredentialRecord | null>;
}
