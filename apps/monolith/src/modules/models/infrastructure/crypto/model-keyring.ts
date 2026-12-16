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
import type { SealedBox } from '../../domain/credential/credential.js';
import { ModelSecrets } from '../../application/ports/secrets.js';

const NodeEnvironmentProduction = 'production';

/**
 * Dedicated AES-256-GCM keyring for user model credentials.
 *
 * Deliberately independent from `CONNECTOR_ENCRYPTION_KEY`: a rotation or
 * compromise of one resource line must not touch the other. Production
 * refuses to start without a valid key; other environments boot without one
 * and reject every secret write rather than storing plaintext.
 */
@Injectable()
export class ModelKeyring extends ModelSecrets implements OnModuleInit {
  private readonly logger = new Logger(ModelKeyring.name);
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
      this.configService?.get<string>(EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY) ??
      '';
    const key = decodeSecretBoxKey(raw);
    if (key == null) {
      const nodeEnv = this.configService?.get<string>(EnvKey.NODE_ENV);
      if (nodeEnv === NodeEnvironmentProduction && raw.trim().length === 0) {
        // Startup validation: the exception filter is not ready during DI init.
        // eslint-disable-next-line error-handling/no-bare-throw-error -- startup gate
        throw new Error(
          `${EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY} is required in production`,
        );
      }
      if (raw.trim().length > 0) {
        // eslint-disable-next-line error-handling/no-bare-throw-error -- startup gate
        throw new Error(
          `${EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY} must be base64 that decodes to 32 bytes`,
        );
      }
      this.logger.warn(
        `${EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY} is unset; assistant model credentials cannot be stored`,
      );
      return;
    }
    this.key = key;
  }

  configured(): boolean {
    return this.key != null;
  }

  keyVersion(): number {
    return 1;
  }

  seal(plaintext: string): SealedBox {
    const sealed: SealedSecret = sealSecret(plaintext, this.requireKey());
    return { cipher: sealed.cipher, iv: sealed.iv, tag: sealed.tag };
  }

  open(sealed: SealedBox, keyVersion: number): string {
    if (keyVersion !== 1) {
      // Unknown key version is a hard failure; never fall back to empty secret.
      // eslint-disable-next-line error-handling/no-bare-throw-error -- invariant guard
      throw new Error(
        `unsupported model credential key version ${String(keyVersion)}`,
      );
    }
    return openSecret(sealed, this.requireKey());
  }

  private requireKey(): Buffer {
    if (this.key == null) {
      // eslint-disable-next-line error-handling/no-bare-throw-error -- invariant guard
      throw new Error(
        `${EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY} is not configured`,
      );
    }
    return this.key;
  }
}
