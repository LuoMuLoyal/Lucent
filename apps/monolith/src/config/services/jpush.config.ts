import { registerAs } from '@nestjs/config';
import { ConfigKey } from '../env/config-keys.enum.js';
import { EnvKey } from '../env/env-keys.enum.js';
import { resolvePushProviderId } from './push-selection.js';

export interface JpushConfig {
  enabled: boolean;
  appKey: string;
  masterSecret: string;
  apnsProduction: boolean;
  apiBaseUrl: string;
}

export const jpushConfig = registerAs(ConfigKey.Jpush, (): JpushConfig => {
  const selected = resolvePushProviderId({
    [EnvKey.PUSH_PROVIDER]: process.env[EnvKey.PUSH_PROVIDER],
    [EnvKey.JPUSH_ENABLED]: process.env[EnvKey.JPUSH_ENABLED],
  });
  return {
    enabled: selected === 'jpush',
    // Sensitive — from .env
    appKey: (process.env[EnvKey.JPUSH_APP_KEY] ?? '').trim(),
    masterSecret: (process.env[EnvKey.JPUSH_MASTER_SECRET] ?? '').trim(),
    apnsProduction: process.env[EnvKey.JPUSH_APNS_PRODUCTION] === 'true',
    apiBaseUrl: (process.env[EnvKey.JPUSH_API_BASE_URL] ?? '').trim(),
  };
});
