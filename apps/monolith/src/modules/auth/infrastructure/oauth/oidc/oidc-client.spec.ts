import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Result } from '../../../../../common/result/index.js';
import type { DomainFailure } from '../../../../../common/result/index.js';
import { OidcClient } from './oidc-client.js';

function collect<T>(
  result: Result<T, DomainFailure>,
): { ok: true; value: T } | { ok: false; error: DomainFailure } {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

function signJwt(
  privateKey: KeyObject,
  payload: Record<string, unknown>,
  kid = 'test-key',
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }),
  ).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createSign('RSA-SHA256')
    .update(`${header}.${body}`)
    .sign(privateKey)
    .toString('base64url');
  return `${header}.${body}.${signature}`;
}

describe('OidcClient', () => {
  let server: Server;
  let issuer: string;
  let privateKey: KeyObject;
  let originalPublicJwk: Record<string, unknown>;
  let currentPublicJwk: Record<string, unknown>;
  let currentKid: string;
  let tokenRequests: URLSearchParams[];
  let tokenIdToken: () => string;

  beforeAll(async () => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    privateKey = pair.privateKey;
    originalPublicJwk = pair.publicKey.export({ format: 'jwk' }) as Record<
      string,
      unknown
    >;
    currentPublicJwk = originalPublicJwk;
    currentKid = 'test-key';
    tokenRequests = [];

    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', issuer);
      if (url.pathname === '/.well-known/openid-configuration') {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            jwks_uri: `${issuer}/jwks`,
          }),
        );
        return;
      }
      if (url.pathname === '/jwks') {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            keys: [
              {
                ...currentPublicJwk,
                kid: currentKid,
                use: 'sig',
                alg: 'RS256',
              },
            ],
          }),
        );
        return;
      }
      if (url.pathname === '/token') {
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
        });
        req.on('end', () => {
          tokenRequests.push(new URLSearchParams(body));
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              access_token: 'access-token',
              token_type: 'Bearer',
              expires_in: 3600,
              id_token: tokenIdToken(),
            }),
          );
        });
        return;
      }
      res.statusCode = 404;
      res.end('not found');
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });
    const { port } = server.address() as AddressInfo;
    issuer = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  });

  beforeEach(() => {
    tokenRequests = [];
    currentKid = 'test-key';
    currentPublicJwk = originalPublicJwk;
    tokenIdToken = () =>
      signJwt(privateKey, {
        iss: issuer,
        aud: 'client-id',
        sub: 'user-sub',
        email: 'user@example.com',
        email_verified: true,
        name: 'Test User',
        picture: 'https://example.com/avatar.png',
        nonce: 'nonce-1',
        exp: Math.floor(Date.now() / 1000) + 600,
      });
  });

  function buildClient(): OidcClient {
    return new OidcClient('logto', 'oauth', {
      issuer,
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://app.example.com/login/oauth/logto',
      scopes: 'openid profile email',
    });
  }

  it('builds an authorize URL from discovery with PKCE and nonce', async () => {
    const client = buildClient();

    const result = collect(
      await client.authorizeUrl({
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge-1',
        callbackUri: 'https://app.example.com/login/oauth/logto',
      }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const url = new URL(result.value);
    expect(`${url.origin}${url.pathname}`).toBe(`${issuer}/authorize`);
    expect(url.searchParams.get('client_id')).toBe('client-id');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid profile email');
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(url.searchParams.get('nonce')).toBe('nonce-1');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://app.example.com/login/oauth/logto',
    );
  });

  it('exchanges a code and returns a normalized profile from a verified ID token', async () => {
    const client = buildClient();

    const result = collect(
      await client.exchangeCode({
        code: 'auth-code',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        callbackUri: 'https://app.example.com/login/oauth/logto',
      }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const profile = result.value;
    expect(profile).toMatchObject({
      provider: 'logto',
      providerUserId: 'user-sub',
      email: 'user@example.com',
      nickname: 'Test User',
      avatar: 'https://example.com/avatar.png',
    });
    expect(profile.emailVerifiedAt).toBeInstanceOf(Date);
    expect(tokenRequests).toHaveLength(1);
    expect(tokenRequests[0]?.get('grant_type')).toBe('authorization_code');
    expect(tokenRequests[0]?.get('code')).toBe('auth-code');
    expect(tokenRequests[0]?.get('code_verifier')).toBe('verifier-1');
    expect(tokenRequests[0]?.get('client_secret')).toBe('client-secret');
  });

  it('rejects an ID token with a mismatched nonce', async () => {
    tokenIdToken = () =>
      signJwt(privateKey, {
        iss: issuer,
        aud: 'client-id',
        sub: 'user-sub',
        nonce: 'other-nonce',
        exp: Math.floor(Date.now() / 1000) + 600,
      });
    const result = collect(
      await buildClient().exchangeCode({
        code: 'auth-code',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        callbackUri: 'https://app.example.com/login/oauth/logto',
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('DEPENDENCY_BAD_GATEWAY');
    }
  });

  it('rejects an ID token signed by another key', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    tokenIdToken = () =>
      signJwt(other.privateKey, {
        iss: issuer,
        aud: 'client-id',
        sub: 'user-sub',
        nonce: 'nonce-1',
        exp: Math.floor(Date.now() / 1000) + 600,
      });
    const result = collect(
      await buildClient().exchangeCode({
        code: 'auth-code',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        callbackUri: 'https://app.example.com/login/oauth/logto',
      }),
    );

    expect(result.ok).toBe(false);
  });

  it('refreshes cached JWKS once when a rotated key signs the ID token', async () => {
    const client = buildClient();
    const first = collect(
      await client.exchangeCode({
        code: 'auth-code',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        callbackUri: 'https://app.example.com/login/oauth/logto',
      }),
    );
    expect(first.ok).toBe(true);

    const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 });
    currentKid = 'rotated-key';
    currentPublicJwk = rotated.publicKey.export({ format: 'jwk' }) as Record<
      string,
      unknown
    >;
    tokenIdToken = () =>
      signJwt(
        rotated.privateKey,
        {
          iss: issuer,
          aud: 'client-id',
          sub: 'user-sub',
          nonce: 'nonce-1',
          exp: Math.floor(Date.now() / 1000) + 600,
        },
        'rotated-key',
      );

    const second = collect(
      await client.exchangeCode({
        code: 'auth-code',
        codeVerifier: 'verifier-1',
        nonce: 'nonce-1',
        callbackUri: 'https://app.example.com/login/oauth/logto',
      }),
    );

    expect(second.ok).toBe(true);
  });

  it('rejects a discovery document whose issuer does not match', async () => {
    const badIssuer = `${issuer}/wrong-issuer`;
    const client = new OidcClient('pocket-id', 'passkey', {
      issuer: badIssuer,
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://app.example.com/login/oauth/pocket-id',
      scopes: 'openid profile email',
    });

    const result = collect(
      await client.authorizeUrl({
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge-1',
      }),
    );

    expect(result.ok).toBe(false);
  });
});
