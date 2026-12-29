import type { ConfigService } from '@nestjs/config';
import { ConfigKey } from '../../../../../config/env/config-keys.enum.js';
import type { OidcConfig } from '../../../../../config/services/oidc.config.js';
import { ConfiguredOidcProviders } from './provider-registry.js';

function build(config: OidcConfig | undefined): ConfiguredOidcProviders {
  const configService = {
    get: vi.fn((key: string) =>
      key === (ConfigKey.Oidc as string) ? config : undefined,
    ),
  } as unknown as ConfigService;
  return new ConfiguredOidcProviders(configService);
}

const provider = {
  issuer: 'https://auth.example.com',
  clientId: 'client',
  clientSecret: 'secret',
  redirectUri: 'https://app.example.com/cb',
  scopes: 'openid profile email',
};

describe('ConfiguredOidcProviders', () => {
  it('returns an empty registry when no provider is configured', () => {
    const registry = build(undefined);

    expect(registry.list()).toEqual([]);
    expect(registry.get('logto')).toBeNull();
    expect(registry.get('pocket-id')).toBeNull();
  });

  it('exposes Logto and Pocket ID in fixed order when both are configured', () => {
    const registry = build({ logto: provider, pocketId: provider });

    expect(registry.list()).toEqual([
      { id: 'logto', kind: 'oauth' },
      { id: 'pocket-id', kind: 'passkey' },
    ]);
    expect(registry.get('logto')?.kind).toBe('oauth');
    expect(registry.get('pocket-id')?.kind).toBe('passkey');
  });

  it('only exposes the configured provider', () => {
    const registry = build({ logto: null, pocketId: provider });

    expect(registry.list()).toEqual([{ id: 'pocket-id', kind: 'passkey' }]);
    expect(registry.get('logto')).toBeNull();
  });
});
