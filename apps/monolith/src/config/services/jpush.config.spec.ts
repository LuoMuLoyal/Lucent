import { ConfigKey } from '../env/config-keys.enum.js';
import { EnvKey } from '../env/env-keys.enum.js';
import { jpushConfig } from './jpush.config.js';

describe('jpushConfig', () => {
  const keys = [
    EnvKey.JPUSH_ENABLED,
    EnvKey.JPUSH_APP_KEY,
    EnvKey.JPUSH_MASTER_SECRET,
    EnvKey.JPUSH_APNS_PRODUCTION,
    EnvKey.JPUSH_API_BASE_URL,
  ];
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of keys) {
      saved[key] = process.env[key];
      Reflect.deleteProperty(process.env, key);
    }
  });

  afterEach(() => {
    for (const key of keys) {
      if (saved[key] === undefined) {
        Reflect.deleteProperty(process.env, key);
      } else {
        process.env[key] = saved[key];
      }
    }
  });

  it('is registered under ConfigKey.Jpush', () => {
    expect(jpushConfig.KEY).toContain(ConfigKey.Jpush);
  });

  it('defaults to disabled credentials and empty apiBaseUrl (defaults live in zod layer)', () => {
    expect(jpushConfig()).toEqual({
      enabled: false,
      appKey: '',
      masterSecret: '',
      apnsProduction: false,
      apiBaseUrl: '',
    });
  });

  it('reads and normalizes configured values', () => {
    process.env[EnvKey.JPUSH_ENABLED] = 'true';
    process.env[EnvKey.JPUSH_APP_KEY] = ' appkey-1 ';
    process.env[EnvKey.JPUSH_MASTER_SECRET] = ' secret-1 ';
    process.env[EnvKey.JPUSH_APNS_PRODUCTION] = 'true';
    process.env[EnvKey.JPUSH_API_BASE_URL] = ' https://api.jpush.cn/ ';

    expect(jpushConfig()).toEqual({
      enabled: true,
      appKey: 'appkey-1',
      masterSecret: 'secret-1',
      apnsProduction: true,
      apiBaseUrl: 'https://api.jpush.cn/',
    });
  });
});
