import { registerAs } from '@nestjs/config';
import { ConfigKey } from '../env/config-keys.enum.js';
import { EnvKey } from '../env/env-keys.enum.js';

export interface OidcProviderConfig {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri?: string;
  readonly scopes: string;
}

export interface OidcConfig {
  readonly logto: OidcProviderConfig | null;
  readonly pocketId: OidcProviderConfig | null;
}

function read(value: string | undefined): string {
  return (value ?? '').trim();
}

function buildProviderConfig(prefix: {
  issuer: EnvKey;
  clientId: EnvKey;
  clientSecret: EnvKey;
  redirectUri: EnvKey;
}): OidcProviderConfig | null {
  const issuer = read(process.env[prefix.issuer]);
  const clientId = read(process.env[prefix.clientId]);
  const clientSecret = read(process.env[prefix.clientSecret]);
  if (issuer === '' || clientId === '' || clientSecret === '') {
    return null;
  }
  const redirectUri = read(process.env[prefix.redirectUri]);
  return {
    issuer,
    clientId,
    clientSecret,
    ...(redirectUri !== '' ? { redirectUri } : {}),
    scopes: 'openid profile email',
  };
}

/**
 * OIDC upstreams: Logto aggregates social OAuth connectors, Pocket ID serves
 * passkey sign-in. Both are configured through environment variables; an
 * incomplete configuration is rejected at startup by
 * `assertOidcEnvironment`, while a completely absent one simply leaves that
 * provider disabled.
 */
export const oidcConfig = registerAs(ConfigKey.Oidc, (): OidcConfig => ({
  logto: buildProviderConfig({
    issuer: EnvKey.LOGTO_ISSUER,
    clientId: EnvKey.LOGTO_CLIENT_ID,
    clientSecret: EnvKey.LOGTO_CLIENT_SECRET,
    redirectUri: EnvKey.LOGTO_REDIRECT_URI,
  }),
  pocketId: buildProviderConfig({
    issuer: EnvKey.POCKET_ID_ISSUER,
    clientId: EnvKey.POCKET_ID_CLIENT_ID,
    clientSecret: EnvKey.POCKET_ID_CLIENT_SECRET,
    redirectUri: EnvKey.POCKET_ID_REDIRECT_URI,
  }),
}));
