/**
 * 身份层的本地凭据常量。
 *
 * 本地凭据身份是单行 `providerId = 'credential'`（`issuer` 为
 * `local:credential`，`accountId` 即 userId，一个用户至多一条）；OIDC 登录
 * 链接（`logto` / `pocket-id`）各是一条独立身份行
 * （`issuer = providerId = OIDC issuer / provider id`，`accountId = sub`）。
 *
 * 领域纯度：不 import 任何东西。
 */

/** `providerId` of the local email+password identity. */
export const CREDENTIAL_PROVIDER_ID = 'credential';

/** `issuer` recorded on local email+password identities. */
export const LOCAL_CREDENTIAL_ISSUER = 'local:credential';
