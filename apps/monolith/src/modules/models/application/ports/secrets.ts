import type { SealedBox } from '../../domain/credential/credential.js';

export abstract class ModelSecrets {
  /** False when the process has no encryption key; secret writes fail closed. */
  abstract configured(): boolean;
  abstract keyVersion(): number;
  abstract seal(plaintext: string): SealedBox;
  abstract open(sealed: SealedBox, keyVersion: number): string;
}
