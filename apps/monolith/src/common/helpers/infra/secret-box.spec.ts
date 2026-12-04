import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  decodeSecretBoxKey,
  openSecret,
  sealSecret,
  SECRET_BOX_KEY_BYTES,
} from './secret-box.js';

describe('secret box', () => {
  const key = randomBytes(SECRET_BOX_KEY_BYTES);

  it('round-trips a plaintext and uses a fresh iv each time', () => {
    const first = sealSecret('token-a', key);
    const second = sealSecret('token-a', key);
    expect(openSecret(first, key)).toBe('token-a');
    expect(first.iv.equals(second.iv)).toBe(false);
  });

  it('rejects a tampered tag', () => {
    const sealed = sealSecret('token-a', key);
    const tag = Buffer.from(sealed.tag);
    tag[0] = (tag[0] ?? 0) ^ 0xff;
    expect(() => openSecret({ ...sealed, tag }, key)).toThrow();
  });

  it('rejects a key of the wrong length', () => {
    expect(decodeSecretBoxKey(Buffer.alloc(16).toString('base64'))).toBeNull();
    expect(decodeSecretBoxKey('')).toBeNull();
    expect(decodeSecretBoxKey(key.toString('base64'))).not.toBeNull();
  });
});
