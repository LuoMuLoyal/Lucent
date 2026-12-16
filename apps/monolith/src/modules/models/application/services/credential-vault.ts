import { Injectable } from '@nestjs/common';
import {
  parseCredentialPayload,
  type CredentialPayload,
  type CredentialPayloadKind,
  type CredentialRecord,
  type CredentialWrite,
  type SealedBox,
} from '../../domain/credential/credential.js';
import type { ModelAuthMethod } from '../../domain/shared/model-values.js';
import type { CloudConnectionConfig } from '../../domain/connection/connection.js';
import { ModelSecrets } from '../ports/secrets.js';

const SECRET_PAYLOAD_MAX = 256 * 1024;

export type CredentialInput = {
  readonly [K in keyof CredentialPayload]?: CredentialPayload[K] | undefined;
};

export interface PreparedCredential {
  readonly write: CredentialWrite;
  readonly identitySummary: string | null;
  readonly expiresAt: Date | null;
}

const PROVIDER_SECRET_FIELDS: readonly (keyof CredentialInput)[] = [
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
  'profileName',
  'roleArn',
  'externalId',
  'webIdentityToken',
  'federationToken',
  'subjectToken',
  'tenantId',
  'clientAssertion',
  'expiresAt',
];

export function credentialPayloadKind(
  method: ModelAuthMethod,
): CredentialPayloadKind {
  switch (method) {
    case 'api_key':
    case 'cloudflare_token':
    case 'azure_api_key':
      return 'api_key';
    case 'oauth':
      return 'oauth_tokens';
    case 'gcp_service_account':
      return 'service_account';
    case 'gcp_workload_identity':
    case 'aws_web_identity':
    case 'aws_instance_identity':
      return 'workload_identity';
    default:
      return 'cloud_credentials';
  }
}

function hasValue(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Validates the secret payload required by an auth method and produces the
 * non-secret identity hint for status UI. Never returns secret values.
 */
export function validateCredentialInput(
  method: ModelAuthMethod,
  input: CredentialInput,
  cloud: CloudConnectionConfig,
):
  | { readonly ok: true; readonly identitySummary: string | null }
  | { readonly ok: false; readonly reason: string } {
  switch (method) {
    case 'none':
      return { ok: true, identitySummary: null };
    case 'api_key':
    case 'cloudflare_token':
    case 'azure_api_key':
      if (!hasValue(input.apiKey)) {
        return { ok: false, reason: 'api_key_required' };
      }
      return {
        ok: true,
        identitySummary:
          method === 'cloudflare_token'
            ? `account ${cloud.accountId ?? 'configured'}`
            : 'API key',
      };
    case 'oauth':
      if (!hasValue(input.accessToken) && !hasValue(input.refreshToken)) {
        return { ok: false, reason: 'oauth_tokens_required' };
      }
      return { ok: true, identitySummary: 'OAuth account' };
    case 'aws_access_key':
      if (!hasValue(input.accessKeyId) || !hasValue(input.secretAccessKey)) {
        return { ok: false, reason: 'aws_keys_required' };
      }
      return {
        ok: true,
        identitySummary: `AWS access key ${maskTail(input.accessKeyId ?? '')}`,
      };
    case 'aws_profile':
      if (!hasValue(input.profileName)) {
        return { ok: false, reason: 'aws_profile_required' };
      }
      return {
        ok: true,
        identitySummary: `AWS profile ${input.profileName ?? ''}`,
      };
    case 'aws_assume_role':
      if (!hasValue(cloud.roleArn)) {
        return { ok: false, reason: 'aws_role_arn_required' };
      }
      if (
        !hasValue(input.accessKeyId) &&
        !hasValue(input.sourceAccessKeyId) &&
        !hasValue(input.sourceRefreshToken)
      ) {
        return { ok: false, reason: 'aws_source_credentials_required' };
      }
      return {
        ok: true,
        identitySummary: `AWS role ${maskArn(cloud.roleArn ?? '')}`,
      };
    case 'aws_web_identity':
      if (!hasValue(cloud.roleArn) || !hasValue(input.webIdentityToken)) {
        return { ok: false, reason: 'aws_web_identity_fields_required' };
      }
      return {
        ok: true,
        identitySummary: `AWS web identity ${maskArn(cloud.roleArn ?? '')}`,
      };
    case 'aws_instance_identity':
      return { ok: false, reason: 'instance_identity_not_user_selectable' };
    case 'gcp_service_account':
      if (!hasValue(input.serviceAccountJson)) {
        return { ok: false, reason: 'service_account_json_required' };
      }
      {
        const summary = summariseServiceAccount(input.serviceAccountJson ?? '');
        if (summary == null) {
          return { ok: false, reason: 'service_account_json_invalid' };
        }
        return { ok: true, identitySummary: summary };
      }
    case 'gcp_adc':
      if (
        !hasValue(input.serviceAccountJson) &&
        !hasValue(input.refreshToken)
      ) {
        return { ok: false, reason: 'gcp_adc_credentials_required' };
      }
      return { ok: true, identitySummary: 'Google ADC' };
    case 'gcp_workload_identity':
      if (
        !hasValue(cloud.audience) ||
        (!hasValue(input.subjectToken) && !hasValue(input.serviceAccountJson))
      ) {
        return { ok: false, reason: 'gcp_workload_identity_fields_required' };
      }
      return { ok: true, identitySummary: 'Google workload identity' };
    case 'azure_identity':
      if (
        !hasValue(cloud.tenantId) ||
        !hasValue(input.clientId) ||
        (!hasValue(input.clientSecret) && !hasValue(input.clientAssertion))
      ) {
        return { ok: false, reason: 'azure_identity_fields_required' };
      }
      return {
        ok: true,
        identitySummary: `Azure tenant ${maskTail(cloud.tenantId ?? '')}`,
      };
  }
}

function maskTail(value: string): string {
  if (value.length <= 8) return '••••';
  return `••••${value.slice(-4)}`;
}

function maskArn(arn: string): string {
  const parts = arn.split(':');
  const roleName = parts[parts.length - 1] ?? arn;
  return maskTail(roleName);
}

function summariseServiceAccount(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed['type'] !== 'service_account') return null;
    const email = parsed['client_email'];
    if (typeof email !== 'string' || email.length === 0) return null;
    return `service account ${email}`;
    // eslint-disable-next-line error-handling/no-silent-catch -- malformed JSON is a validation result, not an error to log
  } catch {
    return null;
  }
}

export function extractCredentialPayload(
  input: CredentialInput,
): CredentialPayload {
  const out: Record<string, unknown> = {};
  for (const field of PROVIDER_SECRET_FIELDS) {
    const value = input[field];
    if (value !== undefined) out[field] = value;
  }
  // Extra assume-role source fields are folded into the sealed payload.
  for (const field of [
    'sourceAccessKeyId',
    'sourceSecretAccessKey',
    'sourceSessionToken',
    'sourceRefreshToken',
    'sourceClientId',
    'sourceClientSecret',
  ] as const) {
    const value = input[field];
    if (value !== undefined) out[field] = value;
  }
  return out;
}

@Injectable()
export class CredentialVault {
  constructor(private readonly secrets: ModelSecrets) {}

  prepare(input: {
    connectionId: string;
    userId: string;
    authMethod: ModelAuthMethod;
    cloudConfig: CloudConnectionConfig;
    credential: CredentialInput;
    scopes?: readonly string[];
    tokenType?: string | null;
    expiresAt?: Date | null;
  }): PreparedCredential | { readonly error: string } {
    if (!this.secrets.configured()) {
      return { error: 'encryption_key_unconfigured' };
    }
    const validated = validateCredentialInput(
      input.authMethod,
      input.credential,
      input.cloudConfig,
    );
    if (!validated.ok) return { error: validated.reason };
    const payload = extractCredentialPayload(input.credential);
    const serialized = JSON.stringify(payload);
    if (serialized.length > SECRET_PAYLOAD_MAX) {
      return { error: 'credential_too_large' };
    }
    const sealed = this.secrets.seal(serialized);
    const expiresAt =
      input.expiresAt ??
      (typeof payload.expiresAt === 'number'
        ? new Date(payload.expiresAt)
        : null);
    return {
      write: {
        connectionId: input.connectionId,
        userId: input.userId,
        sealed,
        kind: credentialPayloadKind(input.authMethod),
        tokenType: input.tokenType ?? input.credential.tokenType ?? null,
        scopes: input.scopes ?? [],
        keyVersion: this.secrets.keyVersion(),
        expiresAt,
        refreshedAt: new Date(),
      },
      identitySummary: validated.identitySummary,
      expiresAt,
    };
  }

  openPayload(record: CredentialRecord): CredentialPayload | null {
    if (record.revokedAt != null) return null;
    const plaintext = this.secrets.open(record.sealed, record.keyVersion);
    return parseCredentialPayload(JSON.parse(plaintext));
  }

  reseal(plaintext: CredentialPayload): SealedBox {
    const serialized = JSON.stringify(plaintext);
    if (serialized.length > SECRET_PAYLOAD_MAX) {
      // eslint-disable-next-line error-handling/no-bare-throw-error -- invariant guard
      throw new Error('credential payload exceeds size limit');
    }
    return this.secrets.seal(serialized);
  }

  keyConfigured(): boolean {
    return this.secrets.configured();
  }

  keyVersion(): number {
    return this.secrets.keyVersion();
  }
}
