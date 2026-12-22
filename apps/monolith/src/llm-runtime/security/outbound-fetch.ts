import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Logger } from '@nestjs/common';

const logger = new Logger('OutboundFetchGuard');

const MAX_REDIRECTS = 3;
const DEFAULT_DNS_TIMEOUT_MS = 5000;

export interface OutboundGuardOptions {
  /** Deployment-level opt-in for private / loopback model endpoints. */
  readonly allowPrivate: boolean;
  /** Injectable DNS lookup for tests. */
  readonly lookup?: (
    hostname: string,
  ) => Promise<readonly { address: string; family: number }[]>;
}

export class OutboundTargetBlockedError extends Error {
  constructor(readonly reason: string) {
    super(`Outbound target blocked: ${reason}`);
    this.name = OutboundTargetBlockedError.name;
  }
}

function parseIpv4(address: string): [number, number, number, number] | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/u.test(part)) return null;
    const value = Number(part);
    if (value < 0 || value > 255) return null;
    octets.push(value);
  }
  return [octets[0] ?? 0, octets[1] ?? 0, octets[2] ?? 0, octets[3] ?? 0];
}

function isPrivateIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 0) return true; // "this" network
  if (a === 10) return true; // RFC1918
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0 && octets[2] === 0) return true;
  if (a === 192 && b === 0 && octets[2] === 2) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && octets[2] === 100) return true;
  if (a === 203 && b === 0 && octets[2] === 113) return true;
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

function parseIpv6(address: string): number[] | null {
  const lower = address.toLowerCase();
  const zoneIndex = lower.indexOf('%');
  const withoutZone = zoneIndex >= 0 ? lower.slice(0, zoneIndex) : lower;
  const halves = withoutZone.split('::');
  if (halves.length > 2) return null;
  const parseGroups = (part: string): number[] | null => {
    if (part.length === 0) return [];
    const groups = part.split(':');
    const out: number[] = [];
    for (const group of groups) {
      if (!/^[0-9a-f]{1,4}$/u.test(group)) return null;
      out.push(parseInt(group, 16));
    }
    return out;
  };
  const left = parseGroups(halves[0] ?? '');
  const right = halves.length === 2 ? parseGroups(halves[1] ?? '') : [];
  if (left == null || right == null) return null;
  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    groups = left;
  }
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const group of groups) {
    bytes.push((group >> 8) & 0xff, group & 0xff);
  }
  return bytes;
}

function isPrivateIpv6(bytes: number[]): boolean {
  if (bytes.length !== 16) return true;
  const allZeroPrefix13 = bytes.slice(0, 13).every((b) => b === 0);
  if (
    allZeroPrefix13 &&
    bytes[13] === 0 &&
    bytes[14] === 0 &&
    bytes[15] === 1
  ) {
    return true; // ::1
  }
  if (bytes.every((b) => b === 0)) return true; // ::
  // ::ffff:a.b.c.d IPv4-mapped
  if (
    bytes.slice(0, 10).every((b) => b === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff
  ) {
    const octets: [number, number, number, number] = [
      bytes[12] ?? 0,
      bytes[13] ?? 0,
      bytes[14] ?? 0,
      bytes[15] ?? 0,
    ];
    return isPrivateIpv4(octets);
  }
  if (((bytes[0] ?? 0) & 0xfe) === 0xfc) return true; // fc00::/7 unique local
  if (bytes[0] === 0xfe && ((bytes[1] ?? 0) & 0xc0) === 0x80) return true; // fe80::/10 link-local
  if (bytes[0] === 0xff) return true; // multicast
  if (bytes[0] === 0x01 && bytes[1] === 0x00) return true; // discard
  if (
    bytes[0] === 0x20 &&
    bytes[1] === 0x01 &&
    bytes[2] === 0x0d &&
    bytes[3] === 0xb8
  ) {
    return true; // documentation
  }
  return false;
}

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const octets = parseIpv4(address);
    return octets == null ? true : isPrivateIpv4(octets);
  }
  if (family === 6) {
    const bytes = parseIpv6(address);
    return bytes == null ? true : isPrivateIpv6(bytes);
  }
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

/**
 * Validates one URL and resolves DNS. Throws OutboundTargetBlockedError when
 * the scheme, embedded credentials, hostname, or any resolved address is not
 * allowed. Literal IP addresses are checked without DNS.
 */
export async function assertOutboundUrlAllowed(
  rawUrl: string,
  options: OutboundGuardOptions,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new OutboundTargetBlockedError('invalid_url');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new OutboundTargetBlockedError('unsupported_scheme');
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new OutboundTargetBlockedError('embedded_credentials');
  }
  if (url.hash.length > 0) {
    throw new OutboundTargetBlockedError('fragment_not_allowed');
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/gu, '');
  if (hostname.length === 0) {
    throw new OutboundTargetBlockedError('missing_host');
  }
  if (options.allowPrivate) return url;
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) {
    throw new OutboundTargetBlockedError('loopback_host');
  }
  const literalFamily = isIP(hostname);
  if (literalFamily !== 0) {
    if (isBlockedAddress(hostname)) {
      throw new OutboundTargetBlockedError('private_address');
    }
    return url;
  }
  const resolver = options.lookup ?? defaultLookup;
  let addresses: readonly { address: string; family: number }[];
  try {
    addresses = await resolver(hostname);
  } catch (error) {
    logger.warn(
      `DNS resolution failed for outbound target: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new OutboundTargetBlockedError('dns_failed');
  }
  if (addresses.length === 0) {
    throw new OutboundTargetBlockedError('dns_empty');
  }
  for (const entry of addresses) {
    if (isBlockedAddress(entry.address)) {
      throw new OutboundTargetBlockedError('private_address');
    }
  }
  return url;
}

async function defaultLookup(
  hostname: string,
): Promise<readonly { address: string; family: number }[]> {
  const timeout = new Promise<never>((_, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('dns_timeout'));
    }, DEFAULT_DNS_TIMEOUT_MS);
    timer.unref();
  });
  const result = await Promise.race([
    dnsLookup(hostname, { all: true, verbatim: true }),
    timeout,
  ]);
  return result;
}

/**
 * Wraps fetch so every request (including same-origin redirects) passes the
 * outbound URL policy. Cross-origin redirects are refused so auth headers can
 * never be forwarded to a different host. Pass this as pi-ai's `fetch` option.
 */
export function createGuardedFetch(
  options: OutboundGuardOptions,
): typeof globalThis.fetch {
  const guarded = async (
    input: Parameters<typeof globalThis.fetch>[0],
    init?: Parameters<typeof globalThis.fetch>[1],
  ): Promise<Response> => {
    let currentUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    let currentInit: RequestInit | undefined =
      init == null ? undefined : { ...init };
    let request = input;
    const initialOrigin = new URL(currentUrl).origin;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const url = await assertOutboundUrlAllowed(currentUrl, options);
      currentUrl = url.toString();
      const response = await fetchWithManualRedirect(
        typeof input === 'string' || input instanceof URL
          ? currentUrl
          : request,
        { ...currentInit, redirect: 'manual' },
      );
      if (response.status < 300 || response.status >= 400) {
        return response;
      }
      const location = response.headers.get('location');
      if (location == null) return response;
      const nextUrl = new URL(location, currentUrl);
      if (nextUrl.origin !== initialOrigin) {
        throw new OutboundTargetBlockedError('cross_origin_redirect');
      }
      currentUrl = nextUrl.toString();
      request = currentUrl;
      currentInit = init == null ? undefined : { ...init };
    }
    throw new OutboundTargetBlockedError('too_many_redirects');
  };
  // Bun extends `fetch` with a static `preconnect` helper; Node's type does
  // not have it. Delegate when the runtime provides it so the wrapper is
  // assignable to `typeof fetch` on both runtimes.
  const nativePreconnect = (
    globalThis.fetch as unknown as {
      preconnect?: (
        url: string | URL,
        options?: {
          dns?: boolean;
          tcp?: boolean;
          http?: boolean;
          https?: boolean;
        },
      ) => void;
    }
  ).preconnect;
  return Object.assign(guarded, {
    preconnect: (
      url: string | URL,
      options?: {
        dns?: boolean;
        tcp?: boolean;
        http?: boolean;
        https?: boolean;
      },
    ): void => {
      nativePreconnect?.(url, options);
    },
  });
}

function fetchWithManualRedirect(
  input: Parameters<typeof globalThis.fetch>[0],
  init: RequestInit,
): Promise<Response> {
  return fetch(input, init);
}
