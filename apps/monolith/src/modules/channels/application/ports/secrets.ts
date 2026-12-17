import type { SealedSecret } from '../../../../common/helpers/infra/secret-box.js';

export abstract class ChannelSecrets {
  abstract configured(): boolean;
  abstract seal(plaintext: string): SealedSecret;
  abstract open(sealed: SealedSecret): string;
}
