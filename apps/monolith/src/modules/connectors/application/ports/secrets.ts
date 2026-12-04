import type { SealedSecret } from '../../../../common/helpers/infra/secret-box.js';

export abstract class ConnectorSecrets {
  /** False when the process has no encryption key. Writes that need one fail. */
  abstract configured(): boolean;
  abstract seal(plaintext: string): SealedSecret;
  abstract open(sealed: SealedSecret): string;
}
