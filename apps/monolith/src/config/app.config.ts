import { registerAs } from '@nestjs/config';
import { ConfigKey } from './env/config-keys.enum.js';
import { EnvKey } from './env/env-keys.enum.js';

function parseCorsOrigin(raw: string): boolean | string[] {
  const value = raw.trim();
  if (!value) {
    return false;
  }

  if (value === '*') {
    return true;
  }

  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function parseOAuthCallbackSchemes(raw: string): string[] {
  return raw
    .split(',')
    .map((scheme) =>
      scheme
        .trim()
        .toLowerCase()
        .replace(/:(\/\/)?$/, ''),
    )
    .filter((scheme) => /^[a-z][a-z0-9+.-]*$/.test(scheme));
}

export const appConfig = registerAs(ConfigKey.App, () => {
  const env = process.env[EnvKey.NODE_ENV] ?? 'development';
  const isProduction = env === 'production';

  return {
    env,
    host: process.env[EnvKey.HOST] ?? (isProduction ? '127.0.0.1' : '0.0.0.0'),
    port: Number(process.env[EnvKey.PORT]),
    corsOrigin: parseCorsOrigin(process.env[EnvKey.CORS_ORIGIN] ?? ''),
    oauthCallbackSchemes: parseOAuthCallbackSchemes(
      process.env[EnvKey.OAUTH_CALLBACK_SCHEMES] ?? '',
    ),
    trustProxy: process.env[EnvKey.TRUST_PROXY] === 'true',
    metricsUser: process.env[EnvKey.METRICS_USER]?.trim() || undefined,
    metricsPassword: process.env[EnvKey.METRICS_PASSWORD]?.trim() || undefined,
    publicBaseUrl: process.env[EnvKey.PUBLIC_BASE_URL]?.trim() || '',
  };
});
