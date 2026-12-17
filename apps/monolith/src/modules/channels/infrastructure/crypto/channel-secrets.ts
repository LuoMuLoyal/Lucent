import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  decodeSecretBoxKey,
  openSecret,
  sealSecret,
  type SealedSecret,
} from '../../../../common/helpers/infra/secret-box.js';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import { ChannelSecrets } from '../../application/ports/secrets.js';

const NodeEnvironmentProduction = 'production';

/**
 * AES-256-GCM keyring for IM bot credentials.
 *
 * Prefers CHANNEL_ENCRYPTION_KEY; falls back to CONNECTOR_ENCRYPTION_KEY so
 * self-host can reuse the existing secret-box key.
 */
@Injectable()
export class ChannelKeyring extends ChannelSecrets implements OnModuleInit {
  private readonly logger = new Logger(ChannelKeyring.name);
  private key: Buffer | null = null;

  constructor(
    @Optional()
    @Inject(ConfigService)
    private readonly configService?: ConfigService,
  ) {
    super();
  }

  onModuleInit(): void {
    const channelRaw =
      this.configService?.get<string>(EnvKey.CHANNEL_ENCRYPTION_KEY) ?? '';
    const connectorRaw =
      this.configService?.get<string>(EnvKey.CONNECTOR_ENCRYPTION_KEY) ?? '';
    const raw = channelRaw.trim().length > 0 ? channelRaw : connectorRaw;
    const key = decodeSecretBoxKey(raw);
    if (key == null) {
      const nodeEnv = this.configService?.get<string>(EnvKey.NODE_ENV);
      if (nodeEnv === NodeEnvironmentProduction && raw.trim().length === 0) {
        // eslint-disable-next-line error-handling/no-bare-throw-error -- startup gate
        throw new Error(
          `${EnvKey.CHANNEL_ENCRYPTION_KEY} or ${EnvKey.CONNECTOR_ENCRYPTION_KEY} is required in production`,
        );
      }
      if (raw.trim().length > 0) {
        // eslint-disable-next-line error-handling/no-bare-throw-error -- startup gate
        throw new Error(
          `channel secret box key must be base64 that decodes to 32 bytes`,
        );
      }
      this.logger.warn(
        'Channel encryption key unset; bot secrets cannot be stored',
      );
      return;
    }
    this.key = key;
  }

  configured(): boolean {
    return this.key != null;
  }

  seal(plaintext: string): SealedSecret {
    return sealSecret(plaintext, this.requireKey());
  }

  open(sealed: SealedSecret): string {
    return openSecret(sealed, this.requireKey());
  }

  private requireKey(): Buffer {
    if (this.key == null) {
      // eslint-disable-next-line error-handling/no-bare-throw-error -- invariant guard
      throw new Error('Channel encryption key is not configured');
    }
    return this.key;
  }
}
