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
} from '../../../../common/result/index.js';
import { extractErrorInfo } from '../../../../common/index.js';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import { RuntimeConfigService } from '../../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../../config/runtime/runtime-config.types.js';
import type { OidcProviderId } from '../../application/ports/oidc-provider.js';
import type { OAuthStateEntry } from '../../types/oauth.types.js';

export type { OAuthStateEntry };

/** One in-flight connector authorization. Stored beside login state, not in it. */
export interface ConnectorOAuthState {
  readonly purpose: 'connector';
  readonly userId: string;
  readonly connectorId: string;
  readonly codeVerifier: string;
  readonly callbackUri: string;
  readonly resource?: string;
}

function isConnectorOAuthState(entry: unknown): entry is ConnectorOAuthState {
  if (typeof entry !== 'object' || entry === null) return false;
  const candidate = entry as Partial<ConnectorOAuthState>;
  return (
    candidate.purpose === 'connector' &&
    typeof candidate.userId === 'string' &&
    typeof candidate.connectorId === 'string' &&
    typeof candidate.codeVerifier === 'string' &&
    typeof candidate.callbackUri === 'string' &&
    (candidate.resource === undefined || typeof candidate.resource === 'string')
  );
}

@Injectable()
export class AuthOAuthStateService {
  private static readonly CACHE_KEY_PREFIX = 'auth:oauth-state';

  private readonly logger = new Logger(AuthOAuthStateService.name);
  private readonly envStateTtlMs: number;

  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly configService: ConfigService,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {
    this.envStateTtlMs = Number(
      this.configService.get<string>(EnvKey.OAUTH_STATE_TTL_MS),
    );
  }

  private get stateTtlMs(): number {
    return (
      this.runtimeConfig?.getSnapshot().values[EnvKey.OAUTH_STATE_TTL_MS] ??
      this.envStateTtlMs
    );
  }

  createState(
    provider: OidcProviderId,
    callbackUri?: string,
  ): ResultAsync<
    {
      state: string;
      ttlSec: number;
      codeChallenge: string;
      nonce: string;
      callbackUri?: string;
    },
    DomainFailure
  > {
    const state = randomBytes(24).toString('base64url');
    const codeVerifier = randomBytes(48).toString('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const nonce = randomBytes(24).toString('base64url');
    const normalized = this.normalizeCallbackUri(provider, callbackUri);
    if (normalized.isErr()) {
      return errAsync(normalized.error);
    }
    const normalizedUri = normalized.value;
    const ttlSec = this.stateTtlMs / 1000;

    return fromPromise(
      this.cache
        .set(
          this.stateKey(provider, state),
          {
            provider,
            ...(normalizedUri !== undefined && { callbackUri: normalizedUri }),
            codeVerifier,
            nonce,
          },
          this.stateTtlMs,
        )
        .then(() => {
          this.logger.debug(`OAuth state created (provider=${provider})`);
          return {
            state,
            ttlSec,
            codeChallenge,
            nonce,
            ...(normalizedUri !== undefined && { callbackUri: normalizedUri }),
          };
        }),
      (error) => {
        throw error;
      },
    );
  }

  consume(
    provider: OidcProviderId,
    state: string,
  ): ResultAsync<OAuthStateEntry, DomainFailure> {
    const key = this.stateKey(provider, state);

    return fromPromise(this.cache.get<OAuthStateEntry>(key), (error) => {
      throw error;
    })
      .andThen((entry) =>
        fromPromise(this.cache.del(key), (error) => {
          throw error;
        }).map(() => {
          this.logger.debug(`OAuth state consumed (provider=${provider})`);
          return entry;
        }),
      )
      .andThen((entry) => {
        if (!this.isValidEntry(provider, entry)) {
          return errAsync(this.invalidState());
        }
        return okAsync(entry);
      });
  }

  // ── Private helpers ──

  private stateKey(provider: OidcProviderId, state: string): string {
    const digest = createHash('sha256').update(state).digest('hex');
    return `${AuthOAuthStateService.CACHE_KEY_PREFIX}:${provider}:${digest}`;
  }

  private isValidEntry(
    provider: OidcProviderId,
    entry: unknown,
  ): entry is OAuthStateEntry {
    if (typeof entry !== 'object' || entry === null) return false;
    const candidate = entry as Partial<OAuthStateEntry>;
    return (
      candidate.provider === provider &&
      typeof candidate.codeVerifier === 'string' &&
      typeof candidate.nonce === 'string' &&
      (candidate.callbackUri === undefined ||
        typeof candidate.callbackUri === 'string')
    );
  }

  private normalizeCallbackUri(
    provider: OidcProviderId,
    uri: string | undefined,
  ): Result<string | undefined, DomainFailure> {
    const trimmed = uri?.trim();
    if (!trimmed) return ok(undefined);

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch (error) {
      this.logger.warn(
        { uri: trimmed, error: extractErrorInfo(error).message },
        'Invalid OAuth callback URI',
      );
      return err(this.invalidUri());
    }

    const hostname = parsed.hostname.toLowerCase();
    const isLoopback =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]' ||
      hostname === '::1';

    if (parsed.username.length > 0 || parsed.password.length > 0) {
      return err(this.invalidUri());
    }

    const expectedPath = this.providerCallbackPath(provider);

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      const scheme = parsed.protocol.slice(0, -1).toLowerCase();
      if (!this.isAllowedCallbackScheme(scheme)) {
        return err(this.invalidUri());
      }
      const actualPath =
        parsed.hostname.length > 0
          ? `/${parsed.hostname}${parsed.pathname}`
          : parsed.pathname;
      if (
        parsed.port.length > 0 ||
        parsed.hash.length > 0 ||
        actualPath !== expectedPath
      ) {
        return err(this.invalidUri());
      }
      parsed.search = '';
      return ok(parsed.toString());
    }

    if (isLoopback) {
      if (
        parsed.protocol !== 'http:' ||
        parsed.port.length === 0 ||
        parsed.hash.length > 0
      ) {
        return err(this.invalidUri());
      }
      parsed.search = '';
      return ok(parsed.toString());
    }

    if (
      parsed.protocol !== 'https:' ||
      parsed.pathname !== expectedPath ||
      parsed.hash.length > 0 ||
      !this.isTrustedOrigin(parsed.origin)
    ) {
      return err(this.invalidUri());
    }

    parsed.search = '';
    return ok(parsed.toString());
  }

  private providerCallbackPath(provider: OidcProviderId): string {
    return provider === 'pocket-id'
      ? '/login/oauth/pocket-id'
      : '/login/oauth/logto';
  }

  private isTrustedOrigin(origin: string): boolean {
    const corsOrigin = this.configService.get<boolean | string[]>(
      'app.corsOrigin',
      false,
    );
    return Array.isArray(corsOrigin) && corsOrigin.includes(origin);
  }

  private isAllowedCallbackScheme(scheme: string): boolean {
    const allowed = this.configService.get<string[]>(
      'app.oauthCallbackSchemes',
      [],
    );
    return allowed.includes(scheme);
  }

  private invalidUri(): DomainFailure {
    return createDomainFailure({
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    });
  }

  /**
   * Connector OAuth callbacks share the login whitelist (loopback http with a
   * port, or https on an origin in `CORS_ORIGIN`) and refuse everything else.
   * Login callbacks also pin a provider path; connector callbacks do not,
   * because the client chooses the path. Custom URL schemes stay rejected so
   * the two checks cannot drift into a looser one.
   */
  normalizeConnectorCallbackUri(uri: string): Result<string, DomainFailure> {
    const parsed = this.parseCallbackUrl(uri);
    if (parsed.isErr()) return err(parsed.error);
    const url = parsed.value;
    if (this.isLoopbackHost(url.hostname)) {
      if (
        url.protocol !== 'http:' ||
        url.port.length === 0 ||
        url.hash.length > 0
      ) {
        return err(this.invalidUri());
      }
      url.search = '';
      return ok(url.toString());
    }
    if (
      url.protocol !== 'https:' ||
      url.hash.length > 0 ||
      !this.isTrustedOrigin(url.origin)
    ) {
      return err(this.invalidUri());
    }
    url.search = '';
    return ok(url.toString());
  }

  createConnectorState(entry: {
    userId: string;
    connectorId: string;
    codeVerifier: string;
    callbackUri: string;
    resource?: string;
  }): ResultAsync<{ state: string; ttlSec: number }, DomainFailure> {
    const state = randomBytes(24).toString('base64url');
    const stored = {
      purpose: 'connector' as const,
      userId: entry.userId,
      connectorId: entry.connectorId,
      codeVerifier: entry.codeVerifier,
      callbackUri: entry.callbackUri,
      ...(entry.resource !== undefined ? { resource: entry.resource } : {}),
    };
    return fromPromise(
      this.cache.set(this.connectorStateKey(state), stored, this.stateTtlMs),
      (error) => {
        throw error;
      },
    ).map(() => ({ state, ttlSec: this.stateTtlMs / 1000 }));
  }

  consumeConnectorState(
    state: string,
  ): ResultAsync<ConnectorOAuthState, DomainFailure> {
    const key = this.connectorStateKey(state);
    return fromPromise(this.cache.get<ConnectorOAuthState>(key), (error) => {
      throw error;
    })
      .andThen((entry) =>
        fromPromise(this.cache.del(key), (error) => {
          throw error;
        }).map(() => entry),
      )
      .andThen((entry) => {
        if (!isConnectorOAuthState(entry)) return errAsync(this.invalidState());
        return okAsync(entry);
      });
  }

  private connectorStateKey(state: string): string {
    const digest = createHash('sha256').update(state).digest('hex');
    return `${AuthOAuthStateService.CACHE_KEY_PREFIX}:connector:${digest}`;
  }

  private parseCallbackUrl(uri: string): Result<URL, DomainFailure> {
    const trimmed = uri.trim();
    if (trimmed.length === 0) return err(this.invalidUri());
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch (error) {
      this.logger.warn(
        { uri: trimmed, error: extractErrorInfo(error).message },
        'Invalid OAuth callback URI',
      );
      return err(this.invalidUri());
    }
    if (parsed.username.length > 0 || parsed.password.length > 0) {
      return err(this.invalidUri());
    }
    return ok(parsed);
  }

  private isLoopbackHost(hostname: string): boolean {
    const normalized = hostname.toLowerCase();
    return (
      normalized === 'localhost' ||
      normalized === '127.0.0.1' ||
      normalized === '[::1]' ||
      normalized === '::1'
    );
  }

  private invalidState(): DomainFailure {
    return createDomainFailure({
      kind: 'authentication',
      code: 'AUTH_OAUTH_STATE_INVALID',
    });
  }
}
