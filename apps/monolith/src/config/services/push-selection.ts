import { EnvKey } from '../env/env-keys.enum.js';

export type PushProviderId = 'none' | 'log' | 'jpush';

/**
 * Resolve the effective push backend.
 * `PUSH_PROVIDER` wins when `log` or `jpush`. Legacy: `PUSH_PROVIDER=none`
 * (default) + `JPUSH_ENABLED=true` still selects JPush.
 */
export function resolvePushProviderId(env: {
  [EnvKey.PUSH_PROVIDER]?: string | undefined;
  [EnvKey.JPUSH_ENABLED]?: string | undefined;
}): PushProviderId {
  const provider = (env[EnvKey.PUSH_PROVIDER] ?? 'none').trim();
  if (provider === 'log' || provider === 'jpush') {
    return provider;
  }
  if (provider === 'none' && env[EnvKey.JPUSH_ENABLED] === 'true') {
    return 'jpush';
  }
  return 'none';
}
