import { describe, expect, it } from 'vitest';
import { EnvKey } from '../env/env-keys.enum.js';
import { resolvePushProviderId } from './push-selection.js';

describe('resolvePushProviderId', () => {
  it('defaults to none', () => {
    expect(resolvePushProviderId({})).toBe('none');
  });

  it('selects log and jpush from PUSH_PROVIDER', () => {
    expect(resolvePushProviderId({ [EnvKey.PUSH_PROVIDER]: 'log' })).toBe(
      'log',
    );
    expect(resolvePushProviderId({ [EnvKey.PUSH_PROVIDER]: 'jpush' })).toBe(
      'jpush',
    );
  });

  it('falls back to legacy JPUSH_ENABLED when provider is none', () => {
    expect(
      resolvePushProviderId({
        [EnvKey.PUSH_PROVIDER]: 'none',
        [EnvKey.JPUSH_ENABLED]: 'true',
      }),
    ).toBe('jpush');
  });

  it('does not let legacy override an explicit non-jpush provider', () => {
    expect(
      resolvePushProviderId({
        [EnvKey.PUSH_PROVIDER]: 'log',
        [EnvKey.JPUSH_ENABLED]: 'true',
      }),
    ).toBe('log');
  });
});
