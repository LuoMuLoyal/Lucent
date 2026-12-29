/**
 * OAuth 身份的防腐层（ACL）：归一化的 OIDC profile → 领域值对象。
 */
import type { OAuthIdentity } from '../../domain/account/oauth-identity.js';
import type { OidcProviderProfile } from '../../application/ports/oidc-provider.js';

export function toOAuthIdentity(profile: OidcProviderProfile): OAuthIdentity {
  return {
    provider: profile.provider,
    providerUserId: profile.providerUserId,
    ...(profile.email === undefined ? {} : { email: profile.email }),
    ...(profile.emailVerifiedAt === undefined
      ? {}
      : { emailVerifiedAt: profile.emailVerifiedAt }),
    ...(profile.nickname === undefined ? {} : { nickname: profile.nickname }),
    ...(profile.avatar === undefined ? {} : { avatar: profile.avatar }),
  };
}
