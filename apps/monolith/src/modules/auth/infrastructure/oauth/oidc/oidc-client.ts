import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

import {
  extractErrorInfo,
  fetchWithRetry,
} from '../../../../../common/index.js';
import {
  createDomainFailure,
  err,
  errAsync,
  fromPromise,
  ok,
  okAsync,
  type DomainFailure,
  type Result,
  type ResultAsync,
} from '../../../../../common/result/index.js';
import type {
  OidcAuthorizeInput,
  OidcExchangeInput,
  OidcProvider,
  OidcProviderId,
  OidcProviderKind,
  OidcProviderProfile,
} from '../../../application/ports/oidc-provider.js';
import { toRawProfile } from '../raw-profile.js';
import {
  classifyFetchError,
  dependencyBadGateway,
} from '../dependency-failure.js';

interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

interface Jwk extends Record<string, unknown> {
  kty?: string;
  kid?: string;
  use?: string;
  alg?: string;
}

interface JwksDocument {
  keys?: Jwk[];
}

interface TokenResponse {
  access_token?: string;
  id_token?: string;
  token_type?: string;
  expires_in?: number;
}

const DISCOVERY_TTL_MS = 3_600_000;
const JWKS_TTL_MS = 3_600_000;
/** Small leeway for clock skew when checking `exp`/`iat`. */
const CLOCK_SKEW_SECONDS = 30;
const JWT_SEGMENT_COUNT = 3;
const MS_PER_SECOND = 1000;

function normalizeIssuer(value: string): string {
  return value.trim().replace(/\/+$/u, '');
}

function decodeJwtPart(part: string): unknown {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Generic OIDC Authorization Code client (confidential, PKCE S256 + nonce).
 *
 * Discovery, JWKS and token exchange are all performed here; the application
 * layer only sees the normalized {@link OidcProviderProfile}. ID tokens are
 * verified against the discovery document's JWKS and checked for `iss`,
 * `aud`, `exp` and `nonce` before any claim is trusted.
 */
@Injectable()
export class OidcClient implements OidcProvider {
  private readonly logger = new Logger(OidcClient.name);
  private discovery: { doc: OidcDiscoveryDocument; fetchedAt: number } | null =
    null;
  private jwks: { keys: Jwk[]; fetchedAt: number } | null = null;

  constructor(
    readonly id: OidcProviderId,
    readonly kind: OidcProviderKind,
    private readonly config: {
      issuer: string;
      clientId: string;
      clientSecret: string;
      redirectUri?: string;
      scopes: string;
    },
  ) {}

  authorizeUrl(input: OidcAuthorizeInput): ResultAsync<string, DomainFailure> {
    return this.getDiscovery().andThen((doc) => {
      const redirectUri = input.callbackUri ?? this.config.redirectUri;
      if (!redirectUri) {
        return errAsync(this.validationFailure());
      }
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: this.config.clientId,
        redirect_uri: redirectUri,
        scope: this.config.scopes,
        state: input.state,
        nonce: input.nonce,
        code_challenge: input.codeChallenge,
        code_challenge_method: 'S256',
      });
      const separator = doc.authorization_endpoint.includes('?') ? '&' : '?';
      return okAsync(
        `${doc.authorization_endpoint}${separator}${params.toString()}`,
      );
    });
  }

  exchangeCode(
    input: OidcExchangeInput,
  ): ResultAsync<OidcProviderProfile, DomainFailure> {
    return this.getDiscovery().andThen((doc) => {
      const redirectUri = input.callbackUri ?? this.config.redirectUri;
      if (!redirectUri) {
        return errAsync(this.validationFailure());
      }
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: redirectUri,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code_verifier: input.codeVerifier,
      });
      return this.fetchJson<Record<string, unknown>>(doc.token_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      })
        .andThen((data) => {
          if (typeof data['error'] === 'string') {
            return errAsync(dependencyBadGateway());
          }
          const token = data as TokenResponse;
          if (
            typeof token.access_token !== 'string' ||
            typeof token.id_token !== 'string' ||
            token.id_token.length === 0
          ) {
            return errAsync(dependencyBadGateway());
          }
          return this.verifyIdToken(doc, token.id_token, input.nonce);
        })
        .map((claims) => this.toProfile(claims));
    });
  }

  // ── discovery / JWKS ────────────────────────────────────────

  private getDiscovery(): ResultAsync<OidcDiscoveryDocument, DomainFailure> {
    const now = Date.now();
    if (this.discovery && now - this.discovery.fetchedAt < DISCOVERY_TTL_MS) {
      return okAsync(this.discovery.doc);
    }
    const url = `${normalizeIssuer(this.config.issuer)}/.well-known/openid-configuration`;
    return this.fetchJson<Record<string, unknown>>(url).andThen((data) => {
      const extracted = this.parseDiscovery(data);
      if (extracted.isErr()) return errAsync(extracted.error);
      const doc = extracted.value;
      this.discovery = { doc, fetchedAt: now };
      return okAsync(doc);
    });
  }

  private parseDiscovery(
    data: Record<string, unknown>,
  ): Result<OidcDiscoveryDocument, DomainFailure> {
    const issuer = data['issuer'];
    const authorizationEndpoint = data['authorization_endpoint'];
    const tokenEndpoint = data['token_endpoint'];
    const jwksUri = data['jwks_uri'];
    const valid =
      typeof issuer === 'string' &&
      normalizeIssuer(issuer) === normalizeIssuer(this.config.issuer) &&
      typeof authorizationEndpoint === 'string' &&
      authorizationEndpoint.length > 0 &&
      typeof tokenEndpoint === 'string' &&
      tokenEndpoint.length > 0 &&
      typeof jwksUri === 'string' &&
      jwksUri.length > 0;
    if (!valid) {
      return err(dependencyBadGateway());
    }
    return ok({
      issuer,
      authorization_endpoint: authorizationEndpoint,
      token_endpoint: tokenEndpoint,
      jwks_uri: jwksUri,
    });
  }

  private getJwksUrl(
    jwksUri: string,
    forceRefresh = false,
  ): ResultAsync<Jwk[], DomainFailure> {
    const now = Date.now();
    if (!forceRefresh && this.jwks && now - this.jwks.fetchedAt < JWKS_TTL_MS) {
      return okAsync(this.jwks.keys);
    }
    return this.fetchJson<Record<string, unknown>>(jwksUri).andThen((data) => {
      const keys = (data as JwksDocument).keys;
      if (!Array.isArray(keys) || keys.length === 0) {
        return errAsync(dependencyBadGateway());
      }
      const validKeys = keys.filter(
        (key): key is Jwk => asRecord(key) !== null,
      );
      this.jwks = { keys: validKeys, fetchedAt: now };
      return okAsync(validKeys);
    });
  }

  // ── ID token verification ───────────────────────────────────

  private verifyIdToken(
    doc: OidcDiscoveryDocument,
    idToken: string,
    expectedNonce: string,
  ): ResultAsync<Record<string, unknown>, DomainFailure> {
    const parts = idToken.split('.');
    if (parts.length !== JWT_SEGMENT_COUNT)
      return errAsync(dependencyBadGateway());
    const [headerPart, payloadPart, signaturePart] = parts as [
      string,
      string,
      string,
    ];

    let header: Record<string, unknown> | null;
    let claims: Record<string, unknown> | null;
    try {
      header = asRecord(decodeJwtPart(headerPart));
      claims = asRecord(decodeJwtPart(payloadPart));
    } catch (error) {
      this.logger.warn(
        { error: extractErrorInfo(error).message },
        'OIDC ID token is not decodable',
      );
      return errAsync(dependencyBadGateway());
    }
    if (!header || !claims) return errAsync(dependencyBadGateway());

    const alg = header['alg'];
    const kid = header['kid'];
    if (
      typeof alg !== 'string' ||
      !['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512'].includes(alg)
    ) {
      return errAsync(dependencyBadGateway());
    }

    const signingInput = `${headerPart}.${payloadPart}`;
    return this.getJwksUrl(doc.jwks_uri).andThen((keys) => {
      if (
        this.matchesKeyAndSignature(alg, kid, keys, signingInput, signaturePart)
      ) {
        return this.validateClaims(doc, claims, expectedNonce);
      }
      // Cached JWKS may predate a key rotation: force one refresh before failing.
      return this.getJwksUrl(doc.jwks_uri, true).andThen((freshKeys) => {
        if (
          !this.matchesKeyAndSignature(
            alg,
            kid,
            freshKeys,
            signingInput,
            signaturePart,
          )
        ) {
          return errAsync(dependencyBadGateway());
        }
        return this.validateClaims(doc, claims, expectedNonce);
      });
    });
  }

  private matchesKeyAndSignature(
    alg: string,
    kid: unknown,
    keys: Jwk[],
    signingInput: string,
    signaturePart: string,
  ): boolean {
    const candidates = keys.filter(
      (key) =>
        (typeof kid !== 'string' || key.kid === kid) &&
        (key.use === undefined || key.use === 'sig') &&
        (key.alg === undefined || key.alg === alg),
    );
    return this.verifySignatureWithAnyKey(
      alg,
      candidates,
      signingInput,
      signaturePart,
    );
  }

  private validateClaims(
    doc: OidcDiscoveryDocument,
    claims: Record<string, unknown>,
    expectedNonce: string,
  ): ResultAsync<Record<string, unknown>, DomainFailure> {
    const nowSeconds = Math.floor(Date.now() / MS_PER_SECOND);
    const iss = claims['iss'];
    const aud = claims['aud'];
    const exp = claims['exp'];
    const nonce = claims['nonce'];
    const sub = claims['sub'];
    const audOk =
      typeof aud === 'string'
        ? aud === this.config.clientId
        : Array.isArray(aud) && aud.includes(this.config.clientId);
    const claimsOk =
      typeof iss === 'string' &&
      normalizeIssuer(iss) === normalizeIssuer(doc.issuer) &&
      audOk &&
      typeof exp === 'number' &&
      exp + CLOCK_SKEW_SECONDS > nowSeconds &&
      nonce === expectedNonce &&
      typeof sub === 'string' &&
      sub.length > 0;
    if (!claimsOk) {
      this.logger.warn(
        { provider: this.id },
        'OIDC ID token claims validation failed',
      );
      return errAsync(dependencyBadGateway());
    }
    return okAsync(claims);
  }

  private verifySignatureWithAnyKey(
    alg: string,
    keys: Jwk[],
    signingInput: string,
    signaturePart: string,
  ): boolean {
    const signature = Buffer.from(signaturePart, 'base64url');
    const data = Buffer.from(signingInput);
    const digest = {
      RS256: 'RSA-SHA256',
      RS384: 'RSA-SHA384',
      RS512: 'RSA-SHA512',
      ES256: 'sha256',
      ES384: 'sha384',
      ES512: 'sha512',
    } as const;
    const algorithm = digest[alg as keyof typeof digest];
    for (const jwk of keys) {
      try {
        const publicKey = createPublicKey({
          key: jwk as unknown as Parameters<typeof createPublicKey>[0] extends {
            key: infer K;
          }
            ? K
            : never,
          format: 'jwk',
        });
        const ok = alg.startsWith('ES')
          ? cryptoVerify(
              algorithm,
              data,
              { key: publicKey, dsaEncoding: 'ieee-p1363' },
              signature,
            )
          : cryptoVerify(algorithm, data, publicKey, signature);
        if (ok) return true;
      } catch (error) {
        this.logger.warn(
          { provider: this.id, error: extractErrorInfo(error).message },
          'Failed to verify OIDC ID token with a JWKS key',
        );
      }
    }
    return false;
  }

  private toProfile(claims: Record<string, unknown>): OidcProviderProfile {
    const email = typeof claims['email'] === 'string' ? claims['email'] : null;
    const emailVerified = claims['email_verified'] === true && email !== null;
    const name =
      typeof claims['name'] === 'string'
        ? claims['name']
        : typeof claims['preferred_username'] === 'string'
          ? claims['preferred_username']
          : null;
    const picture =
      typeof claims['picture'] === 'string' ? claims['picture'] : null;
    return {
      provider: this.id,
      providerUserId: claims['sub'] as string,
      email,
      emailVerifiedAt: emailVerified ? new Date() : null,
      nickname: name,
      avatar: picture,
      rawProfile: toRawProfile({
        sub: claims['sub'] ?? null,
        email,
        email_verified: claims['email_verified'] ?? null,
        name,
        picture,
        preferred_username: claims['preferred_username'] ?? null,
      }),
    };
  }

  // ── HTTP helpers ────────────────────────────────────────────

  private fetchJson<T>(
    url: string,
    init?: RequestInit,
  ): ResultAsync<T, DomainFailure> {
    return fromPromise(
      fetchWithRetry(url, init).then(
        (response) => response.json() as Promise<T>,
      ),
      (error) => {
        const { message, stack } = extractErrorInfo(error);
        this.logger.error(
          { provider: this.id, stack },
          `OIDC request failed: ${message}`,
        );
        return classifyFetchError(error);
      },
    );
  }

  private validationFailure(): DomainFailure {
    return createDomainFailure({
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    });
  }
}
