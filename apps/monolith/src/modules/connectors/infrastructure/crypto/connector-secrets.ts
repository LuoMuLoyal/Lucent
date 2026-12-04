import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import {
  decodeSecretBoxKey,
  openSecret,
  sealSecret,
  type SealedSecret,
} from '../../../../common/helpers/infra/secret-box.js';
import { ConnectorSecrets } from '../../application/ports/secrets.js';

const NodeEnvironmentProduction = 'production';

/**
 * Process-wide key for connector credentials.
 *
 * Production refuses to start when the key is missing or the wrong length.
 * Other environments boot without it and refuse any write that would have to
 * store a secret in the clear.
 */
@Injectable()
export class ConnectorKeyring extends ConnectorSecrets implements OnModuleInit {
  private readonly logger = new Logger(ConnectorKeyring.name);
  private key: Buffer | null = null;

  constructor(
    @Optional()
    @Inject(ConfigService)
    private readonly configService?: ConfigService,
  ) {
    super();
  }

  onModuleInit(): void {
    const raw =
      this.configService?.get<string>(EnvKey.CONNECTOR_ENCRYPTION_KEY) ?? '';
    const key = decodeSecretBoxKey(raw);
    if (key == null) {
      const nodeEnv = this.configService?.get<string>(EnvKey.NODE_ENV);
      if (nodeEnv === NodeEnvironmentProduction && raw.trim().length === 0) {
        // Startup validation: the exception filter is not ready during DI init,
        // so a bare throw is the right signal here (ADR-0012 exemption).
        // eslint-disable-next-line error-handling/no-bare-throw-error -- startup gate
        throw new Error(
          `${EnvKey.CONNECTOR_ENCRYPTION_KEY} is required in production`,
        );
      }
      if (raw.trim().length > 0) {
        // eslint-disable-next-line error-handling/no-bare-throw-error -- startup gate
        throw new Error(
          `${EnvKey.CONNECTOR_ENCRYPTION_KEY} must be base64 that decodes to 32 bytes`,
        );
      }
      this.logger.warn(
        `${EnvKey.CONNECTOR_ENCRYPTION_KEY} is unset; connector secrets cannot be stored`,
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
      // Same gate as `onModuleInit`: sealing without a key would mean either a
      // silent plaintext fallback or a half-written credential.
      // eslint-disable-next-line error-handling/no-bare-throw-error -- invariant guard
      throw new Error(`${EnvKey.CONNECTOR_ENCRYPTION_KEY} is not configured`);
    }
    return this.key;
  }
}
