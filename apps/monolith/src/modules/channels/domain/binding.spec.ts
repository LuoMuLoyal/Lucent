import { describe, expect, it } from 'vitest';

import { pairingCodeUsable, type ChannelPairingCodeState } from './binding.js';

function code(
  overrides: Partial<ChannelPairingCodeState> = {},
): ChannelPairingCodeState {
  return {
    id: 'p1',
    userId: 'u1',
    channel: 'feishu',
    code: 'abcd1234',
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    ...overrides,
  };
}

describe('pairingCodeUsable', () => {
  it('accepts unused unexpired matching channel', () => {
    expect(pairingCodeUsable(code(), new Date(), 'feishu')).toBe(true);
  });

  it('rejects used or expired codes', () => {
    expect(
      pairingCodeUsable(code({ usedAt: new Date() }), new Date(), 'feishu'),
    ).toBe(false);
    expect(
      pairingCodeUsable(
        code({ expiresAt: new Date(Date.now() - 1) }),
        new Date(),
        'feishu',
      ),
    ).toBe(false);
  });

  it('allows empty channel as wildcard', () => {
    expect(
      pairingCodeUsable(code({ channel: '' }), new Date(), 'telegram'),
    ).toBe(true);
  });

  it('rejects channel mismatch', () => {
    expect(pairingCodeUsable(code(), new Date(), 'telegram')).toBe(false);
  });
});
