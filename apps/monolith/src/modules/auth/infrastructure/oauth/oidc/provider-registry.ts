import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ConfigKey } from '../../../../../config/env/config-keys.enum.js';
import type { OidcConfig } from '../../../../../config/services/oidc.config.js';
import {
  OidcProviderRegistry,
  type OidcProvider,
  type OidcProviderDescriptor,
  type OidcProviderId,
} from '../../../application/ports/oidc-provider.js';
import { OidcClient } from './oidc-client.js';

/**
 * Builds the enabled OIDC providers from `oidcConfig`. Providers whose
 * configuration is absent stay out of the registry and therefore out of
 * `GET /auth/providers` and every authorize/callback route.
 */
@Injectable()
export class ConfiguredOidcProviders extends OidcProviderRegistry {
  private readonly providers = new Map<OidcProviderId, OidcProvider>();
  private readonly descriptors: OidcProviderDescriptor[] = [];

  constructor(configService: ConfigService) {
    super();
    const config = configService.get<OidcConfig>(ConfigKey.Oidc);
    if (config?.logto) {
      const client = new OidcClient('logto', 'oauth', config.logto);
      this.providers.set('logto', client);
      this.descriptors.push({ id: 'logto', kind: 'oauth' });
    }
    if (config?.pocketId) {
      const client = new OidcClient('pocket-id', 'passkey', config.pocketId);
      this.providers.set('pocket-id', client);
      this.descriptors.push({ id: 'pocket-id', kind: 'passkey' });
    }
  }

  list(): OidcProviderDescriptor[] {
    return [...this.descriptors];
  }

  get(id: OidcProviderId): OidcProvider | null {
    return this.providers.get(id) ?? null;
  }
}
