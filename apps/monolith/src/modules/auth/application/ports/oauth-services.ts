/**
 * Ports for the OIDC login facade (`application/ports`, ADR-0024).
 *
 * The facade orchestrates state storage, identity rows, notifications and the
 * configured OIDC providers. Declaring their contracts here keeps
 * `application/` depending on shapes, not on `infrastructure/oauth/*`.
 */

import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import type { User } from '../../../../common/contracts/prisma.js';
import type { OidcProviderId, OidcProviderProfile } from './oidc-provider.js';
import type { OAuthStateEntry } from '../../types/oauth.types.js';

/** DI tokens; the interfaces themselves live below. */
export const OAUTH_STATE_PORT = 'OAUTH_STATE_PORT';
export const OAUTH_IDENTITIES_PORT = 'OAUTH_IDENTITIES_PORT';
export const OAUTH_NOTIFICATIONS_PORT = 'OAUTH_NOTIFICATIONS_PORT';

/** Single-use OAuth state (CSRF token, PKCE verifier and nonce) lifecycle. */
export interface OAuthStatePort {
  createState(
    provider: OidcProviderId,
    callbackUri?: string,
  ): ResultAsync<
    {
      state: string;
      ttlSec: number;
      codeChallenge: string;
      nonce: string;
      callbackUri?: string;
    },
    DomainFailure
  >;

  consume(
    provider: OidcProviderId,
    state: string,
  ): ResultAsync<OAuthStateEntry, DomainFailure>;
}

/** OAuth identity row read/write. */
export interface OAuthIdentitiesPort {
  findOrCreateOAuthUser(
    profile: OidcProviderProfile,
  ): ResultAsync<User, DomainFailure>;

  updateOAuthLoginUser(
    user: User,
    profile: OidcProviderProfile,
  ): ResultAsync<User, DomainFailure>;
}

/** Best-effort user-facing notices around OAuth sign-in. */
export interface OAuthNotificationsPort {
  notifyOAuthLogin(
    userId: string,
    profile: OidcProviderProfile,
    locale?: string,
  ): Promise<void>;
}
