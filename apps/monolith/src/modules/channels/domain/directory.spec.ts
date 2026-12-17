import { describe, expect, it } from 'vitest';

import { OFFICIAL_CHANNEL_DIRECTORY, isKnownChannel } from './directory.js';

describe('OFFICIAL_CHANNEL_DIRECTORY', () => {
  it('lists 18 upstream channel keys', () => {
    expect(OFFICIAL_CHANNEL_DIRECTORY).toHaveLength(18);
    expect(isKnownChannel('feishu')).toBe(true);
    expect(isKnownChannel('dingtalk')).toBe(true);
    expect(isKnownChannel('telegram')).toBe(true);
    expect(isKnownChannel('not-a-channel')).toBe(false);
  });

  it('uses unique ids', () => {
    const ids = OFFICIAL_CHANNEL_DIRECTORY.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
