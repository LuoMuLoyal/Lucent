import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';

export type OidcProviderId = 'logto' | 'pocket-id';

export type OidcProviderKind = 'oauth' | 'passkey';

export interface OidcProviderDescriptor {
  readonly id: OidcProviderId;
  readonly kind: OidcProviderKind;
}

export interface OidcProviderProfile {
  readonly provider: OidcProviderId;
  readonly providerUserId: string;
  readonly email?: string | null;
  readonly emailVerifiedAt?: Date | null;
  readonly nickname?: string | null;
  readonly avatar?: string | null;
  readonly rawProfile?: Record<string, unknown>;
}

export interface OidcAuthorizeInput {
  readonly state: string;
  readonly nonce: string;
  readonly codeChallenge: string;
  readonly callbackUri?: string;
}

export interface OidcExchangeInput {
  readonly code: string;
  readonly codeVerifier: string;
  readonly nonce: string;
  readonly callbackUri?: string;
}

/**
 * A configured OIDC upstream. The Lucent backend is a confidential client for
 * both Logto and Pocket ID: authorization uses PKCE S256 plus `nonce`, and the
 * callback exchanges the code with the server-side client secret.
 */
export interface OidcProvider {
  readonly id: OidcProviderId;
  readonly kind: OidcProviderKind;
  authorizeUrl(input: OidcAuthorizeInput): ResultAsync<string, DomainFailure>;
  exchangeCode(
    input: OidcExchangeInput,
  ): ResultAsync<OidcProviderProfile, DomainFailure>;
}

/** Registry of OIDC providers enabled by environment configuration. */
export abstract class OidcProviderRegistry {
  abstract list(): OidcProviderDescriptor[];
  abstract get(id: OidcProviderId): OidcProvider | null;
}
