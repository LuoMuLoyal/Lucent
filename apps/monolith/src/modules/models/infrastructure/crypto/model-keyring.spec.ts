import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import { ModelKeyring } from './model-keyring.js';

function config(values: Record<string, string | undefined>): ConfigService {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe('ModelKeyring', () => {
  it('fails closed when the key is missing in development instead of storing plaintext', () => {
    const keyring = new ModelKeyring(config({}));
    keyring.onModuleInit();
    expect(keyring.configured()).toBe(false);
    expect(() => {
      keyring.seal('secret');
    }).toThrow();
  });

  it('refuses production startup without a valid key', () => {
    const missing = new ModelKeyring(
      config({ [EnvKey.NODE_ENV]: 'production' }),
    );
    expect(() => {
      missing.onModuleInit();
    }).toThrow(/ASSISTANT_MODEL_ENCRYPTION_KEY/);
    const badLength = new ModelKeyring(
      config({
        [EnvKey.NODE_ENV]: 'production',
        [EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY]:
          Buffer.from('short').toString('base64'),
      }),
    );
    expect(() => {
      badLength.onModuleInit();
    }).toThrow(/32 bytes/);
  });

  it('round-trips a secret and rejects tampering or a different key', () => {
    const raw = randomBytes(32).toString('base64');
    const keyring = new ModelKeyring(
      config({ [EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY]: raw }),
    );
    keyring.onModuleInit();
    expect(keyring.configured()).toBe(true);
    const sealed = keyring.seal('top-secret');
    expect(keyring.open(sealed, 1)).toBe('top-secret');
    const tampered = { ...sealed, cipher: Buffer.from(sealed.cipher) };
    tampered.cipher[0] = (tampered.cipher[0] ?? 0) ^ 0xff;
    expect(() => keyring.open(tampered, 1)).toThrow();
    expect(() => keyring.open(sealed, 2)).toThrow();

    const other = new ModelKeyring(
      config({
        [EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY]:
          randomBytes(32).toString('base64'),
      }),
    );
    other.onModuleInit();
    expect(() => other.open(sealed, 1)).toThrow();
    // raw ciphertext bytes never contain the plaintext
    expect(sealed.cipher.toString('utf8')).not.toContain('top-secret');
  });
});
