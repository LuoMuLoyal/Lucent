import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** AES-256-GCM key length. */
export const SECRET_BOX_KEY_BYTES = 32;

/** GCM nonce length. One fresh value per seal. */
const GCM_IV_BYTES = 12;

export interface SealedSecret {
  readonly cipher: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
}

/**
 * Seals `plaintext` with AES-256-GCM.
 *
 * The IV is random per call and the tag is returned separately so the caller
 * can store the three parts in distinct columns. A wrong key length is a
 * programming error: callers check the key before they get here.
 */
export function sealSecret(plaintext: string, key: Buffer): SealedSecret {
  assertKey(key);
  const iv = randomBytes(GCM_IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  return { cipher: encrypted, iv, tag: cipher.getAuthTag() };
}

/**
 * Opens a secret sealed by {@link sealSecret}.
 *
 * A tampered ciphertext, tag, or IV throws. Callers treat that as a broken
 * credential, not as an empty secret.
 */
export function openSecret(sealed: SealedSecret, key: Buffer): string {
  assertKey(key);
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.iv);
  decipher.setAuthTag(sealed.tag);
  return Buffer.concat([
    decipher.update(sealed.cipher),
    decipher.final(),
  ]).toString('utf8');
}

/** Decodes a base64 key and checks it is exactly 32 bytes. */
export function decodeSecretBoxKey(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const key = Buffer.from(trimmed, 'base64');
  return key.length === SECRET_BOX_KEY_BYTES ? key : null;
}

function assertKey(key: Buffer): void {
  if (key.length !== SECRET_BOX_KEY_BYTES) {
    // Programming error, never a request-path failure: callers validate the
    // key at startup (see `ConnectorKeyring`), so reaching here means a caller
    // skipped that check. Throwing keeps the mistake loud.
    // eslint-disable-next-line error-handling/no-bare-throw-error -- invariant, not a domain failure
    throw new Error(
      `secret box key must be ${String(SECRET_BOX_KEY_BYTES)} bytes`,
    );
  }
}
