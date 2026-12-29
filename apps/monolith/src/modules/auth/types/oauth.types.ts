import type { OidcProviderId } from '../application/ports/oidc-provider.js';

export type { OidcProviderId };

export type OAuthProviderName = OidcProviderId;

export interface OAuthAuthorizeResult {
  authorizeUrl: string;
  state: string;
  expiresIn: number;
  callbackUri?: string;
}

/** One in-flight OIDC authorization. */
export interface OAuthStateEntry {
  provider: OidcProviderId;
  callbackUri?: string;
  codeVerifier: string;
  nonce: string;
}
