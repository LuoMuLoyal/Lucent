import { EnvKey } from '../env/env-keys.enum.js';
import { oidcConfig } from './oidc.config.js';

describe('oidcConfig', () => {
  const keysToClean = [
    EnvKey.LOGTO_ISSUER,
    EnvKey.LOGTO_CLIENT_ID,
    EnvKey.LOGTO_CLIENT_SECRET,
    EnvKey.LOGTO_REDIRECT_URI,
    EnvKey.POCKET_ID_ISSUER,
    EnvKey.POCKET_ID_CLIENT_ID,
    EnvKey.POCKET_ID_CLIENT_SECRET,
    EnvKey.POCKET_ID_REDIRECT_URI,
  ];
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of keysToClean) {
      saved[key] = process.env[key];
      Reflect.deleteProperty(process.env, key);
    }
  });

  afterEach(() => {
    for (const key of keysToClean) {
      if (saved[key] !== undefined) process.env[key] = saved[key];
      else Reflect.deleteProperty(process.env, key);
    }
  });

  it('disables both providers when no variables are configured', () => {
    const config = oidcConfig();
    expect(config.logto).toBeNull();
    expect(config.pocketId).toBeNull();
  });

  it('builds Logto and Pocket ID configs from env', () => {
    process.env[EnvKey.LOGTO_ISSUER] = ' https://auth.example.com/ ';
    process.env[EnvKey.LOGTO_CLIENT_ID] = 'logto-client';
    process.env[EnvKey.LOGTO_CLIENT_SECRET] = 'logto-secret';
    process.env[EnvKey.LOGTO_REDIRECT_URI] = 'https://app.example.com/cb';
    process.env[EnvKey.POCKET_ID_ISSUER] = 'https://passkeys.example.com';
    process.env[EnvKey.POCKET_ID_CLIENT_ID] = 'pocket-client';
    process.env[EnvKey.POCKET_ID_CLIENT_SECRET] = 'pocket-secret';

    const config = oidcConfig();

    expect(config.logto).toEqual({
      issuer: 'https://auth.example.com/',
      clientId: 'logto-client',
      clientSecret: 'logto-secret',
      redirectUri: 'https://app.example.com/cb',
      scopes: 'openid profile email',
    });
    expect(config.pocketId).toEqual({
      issuer: 'https://passkeys.example.com',
      clientId: 'pocket-client',
      clientSecret: 'pocket-secret',
      scopes: 'openid profile email',
    });
  });

  it('leaves a provider disabled when its configuration is incomplete', () => {
    process.env[EnvKey.LOGTO_ISSUER] = 'https://auth.example.com';
    process.env[EnvKey.LOGTO_CLIENT_ID] = 'logto-client';

    expect(oidcConfig().logto).toBeNull();
  });
});
