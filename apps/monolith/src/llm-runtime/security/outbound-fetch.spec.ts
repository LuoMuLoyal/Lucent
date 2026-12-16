import { describe, expect, it, vi } from 'vitest';
import {
  assertOutboundUrlAllowed,
  createGuardedFetch,
  isBlockedAddress,
  OutboundTargetBlockedError,
} from './outbound-fetch.js';

const publicLookup = () =>
  Promise.resolve([{ address: '93.184.216.34', family: 4 }]);
const privateLookup = () =>
  Promise.resolve([{ address: '10.0.0.5', family: 4 }]);

describe('outbound URL guard', () => {
  it('classifies private, loopback, link-local, and IPv6 local addresses as blocked', () => {
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '224.0.0.1',
      '0.0.0.0',
      '::1',
      'fc00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      'ff02::1',
    ]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
    expect(isBlockedAddress('93.184.216.34')).toBe(false);
    expect(isBlockedAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('blocks credentials, fragments, bad schemes and private DNS resolutions', async () => {
    await expect(
      assertOutboundUrlAllowed('https://user:pass@example.com/v1', {
        allowPrivate: false,
        lookup: publicLookup,
      }),
    ).rejects.toBeInstanceOf(OutboundTargetBlockedError);
    await expect(
      assertOutboundUrlAllowed('https://example.com/v1#x', {
        allowPrivate: false,
        lookup: publicLookup,
      }),
    ).rejects.toBeInstanceOf(OutboundTargetBlockedError);
    await expect(
      assertOutboundUrlAllowed('file:///etc/passwd', {
        allowPrivate: false,
        lookup: publicLookup,
      }),
    ).rejects.toBeInstanceOf(OutboundTargetBlockedError);
    await expect(
      assertOutboundUrlAllowed('https://rebind.example/v1', {
        allowPrivate: false,
        lookup: privateLookup,
      }),
    ).rejects.toBeInstanceOf(OutboundTargetBlockedError);
    await expect(
      assertOutboundUrlAllowed('https://api.example.com/v1', {
        allowPrivate: false,
        lookup: publicLookup,
      }),
    ).resolves.toBeInstanceOf(URL);
  });

  it('allows private endpoints only when the deployment opted in', async () => {
    await expect(
      assertOutboundUrlAllowed('http://127.0.0.1:11434/v1', {
        allowPrivate: true,
        lookup: privateLookup,
      }),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      assertOutboundUrlAllowed('http://127.0.0.1:11434/v1', {
        allowPrivate: false,
        lookup: privateLookup,
      }),
    ).rejects.toBeInstanceOf(OutboundTargetBlockedError);
  });

  it('refuses cross-origin redirects so credentials never leave the host', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example/steal' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const guarded = createGuardedFetch({
        allowPrivate: false,
        lookup: publicLookup,
      });
      await expect(
        guarded('https://api.example.com/v1/chat', {
          headers: { authorization: 'Bearer secret' },
        }),
      ).rejects.toBeInstanceOf(OutboundTargetBlockedError);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
