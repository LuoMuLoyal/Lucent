import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../../config/env/env-keys.enum.js';
import {
  AMAP_MCP_DEFAULT_TIMEOUT_MS,
  AMAP_MCP_DEFAULT_URL,
} from '../../../config/env/sidecar-defaults.js';
import { RuntimeConfigService } from '../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../config/runtime/runtime-config.types.js';
import {
  CONNECTOR_DEFAULT_TIMEOUT_MS,
  CONNECTOR_MAX_SERVERS_PER_USER,
  CONNECTOR_MAX_TOOLS_PER_SERVER,
} from '../../../config/runtime/schema/connectors.schema.js';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../common/result/index.js';
import { AuthOAuthStateService } from '../../auth/index.js';
import { RunnerApprovals } from '../../runner/application/services/approvals.js';
import {
  ConnectorRepository,
  ConnectorSlugConflict,
  type ConnectorAuthMode,
  type ConnectorRecord,
  type ConnectorStatus,
  type ConnectorTokenIn,
  type ConnectorTransport,
  type CredentialRecord,
} from '../domain/connector.js';
import { ConnectorSecrets } from './ports/secrets.js';
import {
  McpSessions,
  type McpTarget,
  type McpToolDescription,
} from './ports/mcp-session.js';

const SLUG_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
/** Bottleneck of `SLUG_PATTERN`'s quantifier: the stored slug column's cap. */
const SLUG_MAX_LENGTH = 32;
/** RFC 7636 allows 43-128 characters; 32 random bytes encode to 43. */
const PKCE_VERIFIER_BYTES = 32;
const MS_PER_SECOND = 1000;
const SENSITIVE_HEADER = /authorization|api[-_]?key|token|secret|password/i;
const BREAKER_THRESHOLD = 5;
const BREAKER_COOLDOWN_MS = 30_000;
const TOKEN_REFRESH_SKEW_MS = 30_000;
const BUILTIN_AMAP_ID = 'builtin:amap';
const CATALOG_AMAP_ID = 'amap';

export interface ConnectorView {
  readonly id: string;
  readonly slug: string;
  readonly displayName: string;
  readonly kind: 'mcp';
  readonly transport: ConnectorTransport;
  readonly url: string;
  readonly authMode: ConnectorAuthMode;
  readonly enabled: boolean;
  readonly toolAllowList: readonly string[] | null;
  readonly toolDenyList: readonly string[] | null;
  readonly requireConfirm: boolean;
  readonly timeoutMs: number | null;
  readonly hasCredential: boolean;
  readonly status: ConnectorStatus;
  readonly lastError: string | null;
  readonly lastProbedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ConnectorProbeResult {
  readonly ok: boolean;
  readonly status: ConnectorStatus;
  readonly toolCount: number;
  readonly error: string | null;
  readonly toolsPreserved: boolean;
  readonly connector: ConnectorView;
}

export interface ConnectorImportResult {
  readonly items: ConnectorView[];
  readonly rejected: { readonly name: string; readonly reason: string }[];
}

export interface ImportServerEntry {
  readonly url?: string | undefined;
  readonly headers?: Record<string, string> | undefined;
  readonly transport?: ConnectorTransport | undefined;
  readonly type?: string | undefined;
  readonly command?: string | undefined;
  readonly args?: readonly string[] | undefined;
}

export interface RuntimeServerView {
  readonly connectorId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly status: ConnectorStatus;
  readonly timeoutMs: number;
  readonly tools: readonly McpToolDescription[];
  readonly requireConfirm: boolean;
}

export interface CreateConnectorInput {
  readonly slug: string;
  readonly displayName: string;
  readonly url: string;
  readonly transport?: ConnectorTransport;
  readonly authMode: ConnectorAuthMode;
  readonly token?: string;
  readonly tokenIn?: ConnectorTokenIn;
  readonly tokenName?: string;
  readonly staticHeaders?: Record<string, string>;
  readonly toolAllowList?: readonly string[] | null;
  readonly toolDenyList?: readonly string[] | null;
  readonly requireConfirm?: boolean;
  readonly timeoutMs?: number | null;
  readonly oauthAuthorizationUrl?: string;
  readonly oauthTokenUrl?: string;
  readonly oauthClientId?: string;
  readonly oauthClientSecret?: string;
  readonly oauthScopes?: readonly string[];
  readonly oauthResource?: string;
}

const LAST_ERROR_MAX = 500;
const TIMEOUT_MIN_MS = 1_000;
const TIMEOUT_MAX_MS = 120_000;

export interface CatalogEntry {
  readonly id: string;
  readonly slug: string;
  readonly displayName: string;
  readonly description: string;
  readonly transport: ConnectorTransport;
  readonly url: string;
  readonly authMode: ConnectorAuthMode;
  readonly tokenIn: ConnectorTokenIn;
  readonly tokenName: string;
}

interface AccessSecret {
  readonly accessToken: string;
  readonly clientSecret?: string;
}

interface BreakerState {
  failures: number;
  openUntil: number;
}

@Injectable()
export class ConnectorService {
  private readonly logger = new Logger(ConnectorService.name);
  private readonly breaker = new Map<string, BreakerState>();
  private readonly refreshes = new Map<string, Promise<boolean>>();
  private builtinTools: readonly McpToolDescription[] | null = null;
  private builtinStatus: ConnectorStatus = 'ready';

  constructor(
    private readonly repository: ConnectorRepository,
    private readonly secrets: ConnectorSecrets,
    private readonly sessions: McpSessions,
    private readonly oauthState: AuthOAuthStateService,
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
    @Optional() private readonly approvals?: RunnerApprovals,
  ) {}

  list(
    userId: string,
    limit: number,
  ): ResultAsync<{ items: ConnectorView[] }, DomainFailure> {
    const capped = Math.min(limit, this.limits().maxServers);
    return settled(this.repository.list(userId, capped)).map((rows) => ({
      items: rows.map((row) => toView(row, this.limits().timeoutMs)),
    }));
  }

  get(userId: string, id: string): ResultAsync<ConnectorView, DomainFailure> {
    return settled(this.repository.findOwned(userId, id)).andThen((row) =>
      row == null
        ? errAsync(missing())
        : okAsync(toView(row, this.limits().timeoutMs)),
    );
  }

  exportServers(userId: string): ResultAsync<
    {
      mcpServers: Record<
        string,
        { url: string; transport?: ConnectorTransport }
      >;
    },
    DomainFailure
  > {
    return settled(this.repository.list(userId, this.limits().maxServers)).map(
      (rows) => {
        const mcpServers: Record<
          string,
          { url: string; transport?: ConnectorTransport }
        > = {};
        for (const row of rows) {
          mcpServers[row.slug] = {
            url: row.url,
            ...(row.transport !== 'streamable-http'
              ? { transport: row.transport }
              : {}),
          };
        }
        return { mcpServers };
      },
    );
  }

  catalog(): { items: CatalogEntry[] } {
    const url =
      this.configService?.get<string>(EnvKey.AMAP_MCP_URL) ??
      AMAP_MCP_DEFAULT_URL;
    return {
      items: [
        {
          id: CATALOG_AMAP_ID,
          slug: 'amap',
          displayName: '高德地图',
          description: '地图、天气与路径规划',
          transport: 'streamable-http',
          url,
          authMode: 'token',
          tokenIn: 'query',
          tokenName: 'key',
        },
      ],
    };
  }

  create(
    userId: string,
    input: CreateConnectorInput,
  ): ResultAsync<ConnectorView, DomainFailure> {
    return this.insert(userId, input).andThen((row) =>
      this.refreshRow(userId, row.id),
    );
  }

  installCatalog(
    userId: string,
    catalogId: string,
    token?: string,
  ): ResultAsync<ConnectorView, DomainFailure> {
    const entry = this.catalog().items.find((item) => item.id === catalogId);
    if (entry == null) {
      return errAsync(validation('Unknown catalog entry.'));
    }
    const seeded =
      token ??
      (catalogId === CATALOG_AMAP_ID
        ? this.configService?.get<string>(EnvKey.AMAP_MCP_KEY)?.trim()
        : undefined);
    return this.create(userId, {
      slug: entry.slug,
      displayName: entry.displayName,
      url: entry.url,
      transport: entry.transport,
      authMode: entry.authMode,
      tokenIn: entry.tokenIn,
      tokenName: entry.tokenName,
      ...(seeded !== undefined && seeded.length > 0 ? { token: seeded } : {}),
    });
  }

  importServers(
    userId: string,
    servers: Readonly<Record<string, ImportServerEntry>>,
  ): ResultAsync<ConnectorImportResult, DomainFailure> {
    const entries = Object.entries(servers);
    if (entries.length === 0) {
      return errAsync(
        validation('mcpServers must contain at least one server.'),
      );
    }
    const accepted: [string, ImportServerEntry][] = [];
    const rejected: { name: string; reason: string }[] = [];
    for (const [name, server] of entries) {
      const classified = classifyImportEntry(server);
      if (!classified.ok) {
        rejected.push({ name, reason: classified.reason });
        continue;
      }
      accepted.push([name, classified.entry]);
    }
    if (accepted.length === 0) {
      return okAsync({ items: [], rejected });
    }
    return settled(this.repository.count(userId)).andThen((count) => {
      if (count + accepted.length > this.limits().maxServers) {
        return errAsync(validation('Connector limit reached.'));
      }
      return this.importSequential(userId, accepted).map((items) => ({
        items,
        rejected,
      }));
    });
  }

  update(
    userId: string,
    id: string,
    patch: {
      readonly displayName?: string | undefined;
      readonly enabled?: boolean | undefined;
      readonly toolAllowList?: readonly string[] | null | undefined;
      readonly toolDenyList?: readonly string[] | null | undefined;
      readonly requireConfirm?: boolean | undefined;
      readonly url?: string | undefined;
      readonly transport?: ConnectorTransport | undefined;
      readonly timeoutMs?: number | null | undefined;
      readonly token?: string | undefined;
    },
  ): ResultAsync<ConnectorView, DomainFailure> {
    if (patch.url !== undefined && parseHttpUrl(patch.url) == null) {
      return errAsync(validation('Connector URL must be http or https.'));
    }
    if (
      patch.timeoutMs !== undefined &&
      patch.timeoutMs !== null &&
      (patch.timeoutMs < TIMEOUT_MIN_MS || patch.timeoutMs > TIMEOUT_MAX_MS)
    ) {
      return errAsync(
        validation(
          `timeoutMs must be between ${String(TIMEOUT_MIN_MS)} and ${String(TIMEOUT_MAX_MS)}.`,
        ),
      );
    }
    if (patch.token !== undefined && !this.secrets.configured()) {
      return errAsync(
        validation('CONNECTOR_ENCRYPTION_KEY is not configured.'),
      );
    }
    const { token, ...rowPatch } = patch;
    return settled(this.repository.update(userId, id, rowPatch)).andThen(
      (row) => {
        if (row == null) return errAsync(missing());
        if (token === undefined) {
          return okAsync(toView(row, this.limits().timeoutMs));
        }
        return settled(this.rotateToken(row, token)).map((updated) =>
          toView(updated, this.limits().timeoutMs),
        );
      },
    );
  }

  remove(
    userId: string,
    id: string,
  ): ResultAsync<{ deleted: true }, DomainFailure> {
    return settled(this.repository.delete(userId, id)).andThen((deleted) =>
      deleted ? okAsync({ deleted: true as const }) : errAsync(missing()),
    );
  }

  tools(
    userId: string,
    id: string,
  ): ResultAsync<
    { tools: { name: string; description: string; enabled: boolean }[] },
    DomainFailure
  > {
    return settled(this.repository.findOwned(userId, id)).andThen((row) => {
      if (row == null) return errAsync(missing());
      return settled(this.repository.listTools(id)).map((cached) => ({
        tools: cached.map((tool) => ({
          name: tool.remoteName,
          description: tool.description,
          enabled: isToolEnabled(row, tool.remoteName),
        })),
      }));
    });
  }

  refresh(
    userId: string,
    id: string,
  ): ResultAsync<ConnectorView, DomainFailure> {
    return this.refreshRow(userId, id);
  }

  probe(
    userId: string,
    id: string,
  ): ResultAsync<ConnectorProbeResult, DomainFailure> {
    return settled(this.repository.findOwned(userId, id)).andThen((row) => {
      if (row == null) return errAsync(missing());
      return settled(this.runProbe(row));
    });
  }

  startOAuth(
    userId: string,
    connectorId: string,
    callbackUri: string,
  ): ResultAsync<{ authorizationUrl: string; state: string }, DomainFailure> {
    const normalized =
      this.oauthState.normalizeConnectorCallbackUri(callbackUri);
    if (normalized.isErr()) return errAsync(normalized.error);
    return settled(this.repository.findOwned(userId, connectorId)).andThen(
      (row) => {
        if (row == null) return errAsync(missing());
        if (
          row.authMode !== 'oauth' ||
          row.oauthAuthorizationUrl == null ||
          row.oauthTokenUrl == null ||
          row.oauthClientId == null
        ) {
          return errAsync(validation('Connector is not an OAuth connector.'));
        }
        const verifier = randomBytes(PKCE_VERIFIER_BYTES).toString('base64url');
        const challenge = createHash('sha256')
          .update(verifier)
          .digest('base64url');
        return this.oauthState
          .createConnectorState({
            userId,
            connectorId,
            codeVerifier: verifier,
            callbackUri: normalized.value,
            ...(row.oauthResource != null
              ? { resource: row.oauthResource }
              : {}),
          })
          .map(({ state }) => {
            const url = new URL(row.oauthAuthorizationUrl ?? '');
            url.searchParams.set('response_type', 'code');
            url.searchParams.set('client_id', row.oauthClientId ?? '');
            url.searchParams.set('redirect_uri', normalized.value);
            url.searchParams.set('state', state);
            url.searchParams.set('code_challenge', challenge);
            url.searchParams.set('code_challenge_method', 'S256');
            if (row.oauthScopes.length > 0) {
              url.searchParams.set('scope', row.oauthScopes.join(' '));
            }
            if (row.oauthResource != null) {
              url.searchParams.set('resource', row.oauthResource);
            }
            return { authorizationUrl: url.toString(), state };
          });
      },
    );
  }

  completeOAuth(
    userId: string | null,
    code: string,
    state: string,
  ): ResultAsync<{ connected: true; connectorId: string }, DomainFailure> {
    return this.oauthState.consumeConnectorState(state).andThen((entry) => {
      if (userId != null && entry.userId !== userId) {
        return errAsync(missing());
      }
      return settled(
        this.repository.findOwned(entry.userId, entry.connectorId),
      ).andThen((row) => {
        if (
          row == null ||
          row.oauthTokenUrl == null ||
          row.oauthClientId == null
        ) {
          return errAsync(missing());
        }
        return settled(
          this.exchangeAuthorizationCode(
            row,
            entry.codeVerifier,
            code,
            entry.callbackUri,
          ),
        ).andThen((exchanged) =>
          exchanged
            ? okAsync({ connected: true as const, connectorId: row.id })
            : errAsync(validation('OAuth token exchange failed.')),
        );
      });
    });
  }

  async listRuntime(userId: string): Promise<readonly RuntimeServerView[]> {
    const limit = this.limits().maxServers;
    const rows = await this.repository.listEnabled(userId, limit);
    const servers: RuntimeServerView[] = [];
    if (!rows.some((row) => row.slug === CATALOG_AMAP_ID)) {
      const builtin = await this.builtinRuntime();
      if (builtin != null) servers.push(builtin);
    }
    for (const row of rows) {
      if (servers.length >= limit) break;
      servers.push(await this.runtimeFromRow(row));
    }
    return servers;
  }

  async findRuntime(
    userId: string,
    slug: string,
  ): Promise<RuntimeServerView | null> {
    const servers = await this.listRuntime(userId);
    return servers.find((server) => server.slug === slug) ?? null;
  }

  async callRuntime(
    userId: string,
    connectorId: string,
    remoteName: string,
    args: Record<string, unknown>,
  ): Promise<
    | { ok: true; content: unknown }
    | {
        ok: false;
        reason: string;
        approvalId?: string;
        fingerprint?: string;
        summary?: string;
      }
  > {
    if (connectorId === BUILTIN_AMAP_ID) {
      return this.callBuiltin(remoteName, args);
    }
    const row = await this.repository.findOwned(userId, connectorId);
    if (row == null || !row.enabled) {
      return { ok: false, reason: 'unknown_connector' };
    }
    // Model-supplied `approved` is never trusted — only server grants unlock.
    const remoteArgs: Record<string, unknown> = { ...args };
    delete remoteArgs['approved'];
    delete remoteArgs['approvalDecision'];
    delete remoteArgs['approvalId'];

    if (row.requireConfirm) {
      const fingerprint = RunnerApprovals.fingerprintArgs(
        remoteName,
        remoteArgs,
      );
      const grant = this.approvals
        ? await this.approvals.takeGrant({
            userId,
            targetId: connectorId,
            toolName: remoteName,
            fingerprint,
          })
        : null;
      if (!grant) {
        if (this.approvals) {
          const pending = await this.approvals.createPending({
            userId,
            kind: 'connector',
            targetId: connectorId,
            toolName: remoteName,
            fingerprint,
            summary: `${row.displayName}:${remoteName}`,
            args: remoteArgs,
          });
          return {
            ok: false,
            reason: 'confirmation_required',
            approvalId: pending.id,
            fingerprint,
            summary: pending.summary,
          };
        }
        return { ok: false, reason: 'confirmation_required' };
      }
    }
    if (this.breakerOpen(connectorId)) {
      return { ok: false, reason: 'circuit_open' };
    }
    const target = await this.targetForRow(row);
    if (target == null) {
      return { ok: false, reason: 'auth_expired' };
    }
    const outcome = await this.sessions.callTool(
      target,
      remoteName,
      remoteArgs,
    );
    if (!outcome.ok) {
      this.recordFailure(connectorId);
      return outcome;
    }
    this.recordSuccess(connectorId);
    return outcome;
  }

  private importSequential(
    userId: string,
    entries: readonly [string, ImportServerEntry][],
  ): ResultAsync<ConnectorView[], DomainFailure> {
    const items: ConnectorView[] = [];
    let chain: ResultAsync<unknown, DomainFailure> = okAsync(undefined);
    for (const [name, server] of entries) {
      chain = chain.andThen(() => {
        const classified = classifyImportEntry(server);
        if (!classified.ok) {
          return errAsync(validation(classified.reason));
        }
        const { authorization, rest } = splitAuthorization(
          classified.entry.headers ?? {},
        );
        return this.create(userId, {
          slug: sanitizeSlug(name),
          displayName: name,
          url: classified.entry.url,
          transport: classified.entry.transport,
          authMode: authorization == null ? 'none' : 'token',
          ...(authorization != null ? { token: authorization } : {}),
          staticHeaders: rest,
        }).map((view) => {
          items.push(view);
          return view;
        });
      });
    }
    return chain.map(() => items);
  }

  private async rotateToken(
    row: ConnectorRecord,
    token: string,
  ): Promise<ConnectorRecord> {
    const sealed = this.secrets.seal(
      JSON.stringify({ accessToken: token } satisfies AccessSecret),
    );
    await this.repository.writeCredential(row.id, sealed);
    const updated = await this.repository.update(row.userId, row.id, {
      lastStatus: 'ready',
      lastError: null,
    });
    return (
      updated ?? {
        ...row,
        hasCredential: true,
        lastStatus: 'ready',
        lastError: null,
      }
    );
  }

  private insert(
    userId: string,
    input: CreateConnectorInput,
  ): ResultAsync<ConnectorRecord, DomainFailure> {
    if (!SLUG_PATTERN.test(input.slug)) {
      return errAsync(validation('Slug must match ^[a-z][a-z0-9_]{0,31}$.'));
    }
    if (parseHttpUrl(input.url) == null) {
      return errAsync(validation('Connector URL must be http or https.'));
    }
    const headers = input.staticHeaders ?? {};
    if (Object.keys(headers).some((name) => SENSITIVE_HEADER.test(name))) {
      return errAsync(
        validation('Put secrets in the token field, not static headers.'),
      );
    }
    if (input.authMode === 'oauth') {
      if (
        input.oauthAuthorizationUrl == null ||
        input.oauthTokenUrl == null ||
        input.oauthClientId == null
      ) {
        return errAsync(
          validation('OAuth connectors need authorization and token URLs.'),
        );
      }
    }
    if (
      (input.authMode === 'token' || input.authMode === 'oauth') &&
      (input.token != null || input.oauthClientSecret != null) &&
      !this.secrets.configured()
    ) {
      return errAsync(
        validation('CONNECTOR_ENCRYPTION_KEY is not configured.'),
      );
    }
    if (
      input.authMode === 'token' &&
      (input.token == null || input.token.length === 0)
    ) {
      return errAsync(validation('Token auth requires a token.'));
    }
    if (
      input.timeoutMs !== undefined &&
      input.timeoutMs !== null &&
      (input.timeoutMs < TIMEOUT_MIN_MS || input.timeoutMs > TIMEOUT_MAX_MS)
    ) {
      return errAsync(
        validation(
          `timeoutMs must be between ${String(TIMEOUT_MIN_MS)} and ${String(TIMEOUT_MAX_MS)}.`,
        ),
      );
    }
    return settled(this.repository.count(userId)).andThen((count) => {
      if (count >= this.limits().maxServers) {
        return errAsync(validation('Connector limit reached.'));
      }
      return fromPromise(this.persist(userId, input), (error) => {
        if (error instanceof ConnectorSlugConflict) {
          return createDomainFailure({
            kind: 'conflict',
            code: 'RESOURCE_CONFLICT',
          });
        }
        throw error;
      });
    });
  }

  private async persist(
    userId: string,
    input: CreateConnectorInput,
  ): Promise<ConnectorRecord> {
    const needsAuth =
      input.authMode === 'oauth' &&
      (input.token == null || input.token.length === 0);
    const row = await this.repository.create({
      userId,
      slug: input.slug,
      displayName: input.displayName,
      transport: input.transport ?? 'streamable-http',
      url: input.url,
      staticHeaders: input.staticHeaders ?? null,
      authMode: input.authMode,
      tokenIn: input.tokenIn ?? 'header',
      tokenName: input.tokenName ?? 'Authorization',
      toolAllowList: input.toolAllowList ?? null,
      toolDenyList: input.toolDenyList ?? null,
      requireConfirm: input.requireConfirm ?? false,
      timeoutMs: input.timeoutMs ?? null,
      oauthAuthorizationUrl: input.oauthAuthorizationUrl ?? null,
      oauthTokenUrl: input.oauthTokenUrl ?? null,
      oauthClientId: input.oauthClientId ?? null,
      oauthScopes: input.oauthScopes ?? [],
      oauthResource: input.oauthResource ?? null,
      lastStatus: needsAuth ? 'needs_auth' : 'ready',
    });
    if (input.token != null || input.oauthClientSecret != null) {
      const sealed = this.secrets.seal(
        JSON.stringify({
          accessToken: input.token ?? '',
          ...(input.oauthClientSecret != null
            ? { clientSecret: input.oauthClientSecret }
            : {}),
        } satisfies AccessSecret),
      );
      await this.repository.writeCredential(row.id, sealed);
      return { ...row, hasCredential: true };
    }
    return row;
  }

  private refreshRow(
    userId: string,
    id: string,
  ): ResultAsync<ConnectorView, DomainFailure> {
    return settled(this.repository.findOwned(userId, id)).andThen((row) => {
      if (row == null) return errAsync(missing());
      return settled(this.pullTools(row)).map((updated) =>
        toView(updated, this.limits().timeoutMs),
      );
    });
  }

  private async runProbe(row: ConnectorRecord): Promise<ConnectorProbeResult> {
    const cached = await this.repository.listTools(row.id);
    const probedAt = new Date();
    const authStatus = this.missingAuthStatus(row);
    if (authStatus != null) {
      const updated = await this.markOutcome(
        row,
        authStatus,
        authStatus === 'needs_auth'
          ? 'Sign in required.'
          : 'Credentials expired or missing.',
        probedAt,
      );
      return {
        ok: false,
        status: authStatus,
        toolCount: cached.length,
        error: updated.lastError,
        toolsPreserved: true,
        connector: toView(updated, this.limits().timeoutMs),
      };
    }
    const target = await this.targetForRow(row);
    if (target == null) {
      const updated = await this.markOutcome(
        row,
        'auth_expired',
        'Credentials expired or missing.',
        probedAt,
      );
      return {
        ok: false,
        status: 'auth_expired',
        toolCount: cached.length,
        error: updated.lastError,
        toolsPreserved: true,
        connector: toView(updated, this.limits().timeoutMs),
      };
    }
    const listed = await this.sessions.listTools(target);
    if (!listed.ok) {
      const updated = await this.markOutcome(
        row,
        'unreachable',
        truncateError(listed.reason),
        probedAt,
      );
      return {
        ok: false,
        status: 'unreachable',
        toolCount: cached.length,
        error: updated.lastError,
        toolsPreserved: true,
        connector: toView(updated, this.limits().timeoutMs),
      };
    }
    const synced = await this.writeToolCache(row, listed.tools, probedAt);
    return {
      ok: true,
      status: 'ready',
      toolCount: listed.tools.slice(0, this.limits().maxTools).length,
      error: null,
      toolsPreserved: false,
      connector: toView(synced, this.limits().timeoutMs),
    };
  }

  private async pullTools(row: ConnectorRecord): Promise<ConnectorRecord> {
    const probedAt = new Date();
    const authStatus = this.missingAuthStatus(row);
    if (authStatus != null) {
      return this.markOutcome(
        row,
        authStatus,
        authStatus === 'needs_auth'
          ? 'Sign in required.'
          : 'Credentials expired or missing.',
        probedAt,
      );
    }
    const target = await this.targetForRow(row);
    if (target == null) {
      return this.markOutcome(
        row,
        'auth_expired',
        'Credentials expired or missing.',
        probedAt,
      );
    }
    const listed = await this.sessions.listTools(target);
    if (!listed.ok) {
      // Keep the previous tool generation (DSH / Kimi): a failed sync must not
      // wipe a still-usable cache.
      return this.markOutcome(
        row,
        'unreachable',
        truncateError(listed.reason),
        probedAt,
      );
    }
    return this.writeToolCache(row, listed.tools, probedAt);
  }

  private async writeToolCache(
    row: ConnectorRecord,
    tools: readonly McpToolDescription[],
    probedAt: Date,
  ): Promise<ConnectorRecord> {
    const capped = tools.slice(0, this.limits().maxTools);
    await this.repository.replaceTools(
      row.id,
      capped.map((tool) => ({
        remoteName: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        hash: createHash('sha256')
          .update(
            JSON.stringify({
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema,
            }),
          )
          .digest('hex'),
        fetchedAt: probedAt,
      })),
    );
    return this.markOutcome(row, 'ready', null, probedAt);
  }

  private async markOutcome(
    row: ConnectorRecord,
    status: ConnectorStatus,
    error: string | null,
    probedAt: Date,
  ): Promise<ConnectorRecord> {
    const updated = await this.repository.update(row.userId, row.id, {
      lastStatus: status,
      lastError: error,
      lastProbedAt: probedAt,
    });
    return (
      updated ?? {
        ...row,
        lastStatus: status,
        lastError: error,
        lastProbedAt: probedAt,
      }
    );
  }

  private missingAuthStatus(row: ConnectorRecord): ConnectorStatus | null {
    if (row.authMode === 'none') return null;
    if (row.authMode === 'oauth' && !row.hasCredential) return 'needs_auth';
    if (!row.hasCredential) return 'auth_expired';
    return null;
  }

  private async runtimeFromRow(
    row: ConnectorRecord,
  ): Promise<RuntimeServerView> {
    const fresh = await this.ensureFresh(row);
    const status = fresh ?? row.lastStatus;
    const cached =
      status === 'ready' ? await this.repository.listTools(row.id) : [];
    return {
      connectorId: row.id,
      slug: row.slug,
      displayName: row.displayName,
      status,
      timeoutMs: this.limits().timeoutMs,
      requireConfirm: row.requireConfirm,
      tools: cached
        .filter((tool) => isToolEnabled(row, tool.remoteName))
        .map((tool) => ({
          name: tool.remoteName,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
    };
  }

  private async ensureFresh(
    row: ConnectorRecord,
  ): Promise<ConnectorStatus | null> {
    if (row.authMode !== 'oauth') return null;
    const credential = await this.repository.readCredential(row.id);
    if (credential?.expiresAt == null) return null;
    if (credential.expiresAt.getTime() > Date.now() + TOKEN_REFRESH_SKEW_MS) {
      return null;
    }
    const refreshed = await this.refreshSingleFlight(row, credential);
    return refreshed ? 'ready' : 'auth_expired';
  }

  private refreshSingleFlight(
    row: ConnectorRecord,
    credential: CredentialRecord,
  ): Promise<boolean> {
    const existing = this.refreshes.get(row.id);
    if (existing != null) return existing;
    const run = this.refreshTokens(row, credential).finally(() => {
      this.refreshes.delete(row.id);
    });
    this.refreshes.set(row.id, run);
    return run;
  }

  private async refreshTokens(
    row: ConnectorRecord,
    credential: CredentialRecord,
  ): Promise<boolean> {
    if (
      row.oauthTokenUrl == null ||
      credential.refreshCipher == null ||
      credential.refreshIv == null ||
      credential.refreshTag == null
    ) {
      await this.repository.update(row.userId, row.id, {
        lastStatus: 'auth_expired',
      });
      return false;
    }
    let refreshToken = '';
    let clientSecret: string | undefined;
    try {
      refreshToken = this.secrets.open({
        cipher: credential.refreshCipher,
        iv: credential.refreshIv,
        tag: credential.refreshTag,
      });
      clientSecret = this.readAccess(credential)?.clientSecret;
    } catch {
      this.logger.warn(
        `Connector ${row.id} refresh token could not be opened; marking auth_expired`,
      );
      await this.repository.update(row.userId, row.id, {
        lastStatus: 'auth_expired',
      });
      return false;
    }
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: row.oauthClientId ?? '',
    });
    if (clientSecret != null) body.set('client_secret', clientSecret);
    const tokens = await this.postToken(row.oauthTokenUrl, body);
    if (tokens == null) {
      await this.repository.update(row.userId, row.id, {
        lastStatus: 'auth_expired',
      });
      return false;
    }
    await this.storeTokens(row.id, tokens, clientSecret);
    await this.repository.update(row.userId, row.id, { lastStatus: 'ready' });
    return true;
  }

  private async exchangeAuthorizationCode(
    row: ConnectorRecord,
    verifier: string,
    code: string,
    redirectUri: string,
  ): Promise<boolean> {
    if (row.oauthTokenUrl == null || row.oauthClientId == null) return false;
    const existing = await this.repository.readCredential(row.id);
    const clientSecret =
      existing == null ? undefined : this.readAccess(existing)?.clientSecret;
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: row.oauthClientId,
      code_verifier: verifier,
    });
    if (clientSecret != null) body.set('client_secret', clientSecret);
    const tokens = await this.postToken(row.oauthTokenUrl, body);
    if (tokens == null) return false;
    await this.storeTokens(row.id, tokens, clientSecret);
    await this.repository.update(row.userId, row.id, { lastStatus: 'ready' });
    return true;
  }

  private async storeTokens(
    connectorId: string,
    tokens: {
      accessToken: string;
      refreshToken?: string;
      expiresIn?: number;
      scope?: string;
    },
    clientSecret: string | undefined,
  ): Promise<void> {
    const access = this.secrets.seal(
      JSON.stringify({
        accessToken: tokens.accessToken,
        ...(clientSecret != null ? { clientSecret } : {}),
      } satisfies AccessSecret),
    );
    const refresh =
      tokens.refreshToken == null
        ? null
        : this.secrets.seal(tokens.refreshToken);
    await this.repository.writeCredential(connectorId, {
      ...access,
      refreshCipher: refresh?.cipher ?? null,
      refreshIv: refresh?.iv ?? null,
      refreshTag: refresh?.tag ?? null,
      expiresAt:
        tokens.expiresIn == null
          ? null
          : new Date(Date.now() + tokens.expiresIn * MS_PER_SECOND),
      scopes:
        tokens.scope == null
          ? []
          : tokens.scope.split(' ').filter((scope) => scope.length > 0),
    });
  }

  private async postToken(
    tokenUrl: string,
    body: URLSearchParams,
  ): Promise<{
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
    scope?: string;
  } | null> {
    try {
      const response = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(this.limits().timeoutMs),
      });
      if (!response.ok) return null;
      const payload = (await response.json()) as {
        access_token?: unknown;
        refresh_token?: unknown;
        expires_in?: unknown;
        scope?: unknown;
      };
      if (typeof payload.access_token !== 'string') return null;
      return {
        accessToken: payload.access_token,
        ...(typeof payload.refresh_token === 'string'
          ? { refreshToken: payload.refresh_token }
          : {}),
        ...(typeof payload.expires_in === 'number'
          ? { expiresIn: payload.expires_in }
          : {}),
        ...(typeof payload.scope === 'string' ? { scope: payload.scope } : {}),
      };
    } catch (error) {
      this.logger.warn(
        `Token endpoint request failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private async targetForRow(row: ConnectorRecord): Promise<McpTarget | null> {
    const headers = { ...row.staticHeaders };
    let url = row.url;
    const timeoutMs = row.timeoutMs ?? this.limits().timeoutMs;
    if (row.authMode === 'none') {
      return {
        transport: row.transport,
        url,
        headers,
        timeoutMs,
      };
    }
    if (row.authMode === 'oauth') {
      const status = await this.ensureFresh(row);
      if (status === 'auth_expired') return null;
    }
    const credential = await this.repository.readCredential(row.id);
    if (credential == null) return null;
    const access = this.readAccess(credential);
    if (access == null || access.accessToken.length === 0) return null;
    if (row.tokenIn === 'query') {
      const parsed = new URL(url);
      parsed.searchParams.set(row.tokenName, access.accessToken);
      url = parsed.toString();
    } else if (row.tokenName.toLowerCase() === 'authorization') {
      headers[row.tokenName] = `Bearer ${access.accessToken}`;
    } else {
      headers[row.tokenName] = access.accessToken;
    }
    return {
      transport: row.transport,
      url,
      headers,
      timeoutMs,
    };
  }

  private readAccess(credential: CredentialRecord): AccessSecret | null {
    try {
      const parsed = JSON.parse(
        this.secrets.open({
          cipher: credential.cipher,
          iv: credential.iv,
          tag: credential.tag,
        }),
      ) as Partial<AccessSecret>;
      if (typeof parsed.accessToken !== 'string') return null;
      return {
        accessToken: parsed.accessToken,
        ...(typeof parsed.clientSecret === 'string'
          ? { clientSecret: parsed.clientSecret }
          : {}),
      };
    } catch (error) {
      this.logger.warn(
        `Connector credential decryption failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private async builtinRuntime(): Promise<RuntimeServerView | null> {
    const target = this.builtinTarget();
    if (target == null) return null;
    if (this.builtinTools == null) {
      const listed = await this.sessions.listTools(target);
      if (!listed.ok) {
        this.builtinStatus = 'unreachable';
        this.builtinTools = [];
      } else {
        this.builtinStatus = 'ready';
        this.builtinTools = listed.tools.slice(0, this.limits().maxTools);
      }
    }
    return {
      connectorId: BUILTIN_AMAP_ID,
      slug: CATALOG_AMAP_ID,
      displayName: '高德地图',
      status: this.builtinStatus,
      timeoutMs: target.timeoutMs,
      tools: this.builtinStatus === 'ready' ? this.builtinTools : [],
      requireConfirm: false,
    };
  }

  private async callBuiltin(
    remoteName: string,
    args: Record<string, unknown>,
  ): Promise<{ ok: true; content: unknown } | { ok: false; reason: string }> {
    const target = this.builtinTarget();
    if (target == null) return { ok: false, reason: 'unknown_connector' };
    if (this.breakerOpen(BUILTIN_AMAP_ID)) {
      return { ok: false, reason: 'circuit_open' };
    }
    const outcome = await this.sessions.callTool(target, remoteName, args);
    if (!outcome.ok) this.recordFailure(BUILTIN_AMAP_ID);
    else this.recordSuccess(BUILTIN_AMAP_ID);
    return outcome;
  }

  private builtinTarget(): McpTarget | null {
    const values = this.runtimeConfig?.getSnapshot().values;
    const enabled =
      values?.[EnvKey.AMAP_MCP_ENABLED] ??
      this.configService?.get<string>(EnvKey.AMAP_MCP_ENABLED) === 'true';
    const key = this.configService?.get<string>(EnvKey.AMAP_MCP_KEY)?.trim();
    if (!enabled || key == null || key.length === 0) return null;
    const base = (
      values?.[EnvKey.AMAP_MCP_URL] ??
      this.configService?.get<string>(EnvKey.AMAP_MCP_URL) ??
      AMAP_MCP_DEFAULT_URL
    ).replace(/\/+$/, '');
    const url = new URL(base);
    url.searchParams.set('key', key);
    const timeoutMs =
      values?.[EnvKey.AMAP_MCP_TIMEOUT_MS] ??
      this.configService?.get<number>(EnvKey.AMAP_MCP_TIMEOUT_MS) ??
      AMAP_MCP_DEFAULT_TIMEOUT_MS;
    return {
      transport: 'streamable-http',
      url: url.toString(),
      headers: {},
      timeoutMs,
    };
  }

  private limits(): {
    timeoutMs: number;
    maxTools: number;
    maxServers: number;
  } {
    const values = this.runtimeConfig?.getSnapshot().values;
    return {
      timeoutMs:
        values?.[EnvKey.CONNECTOR_DEFAULT_TIMEOUT_MS] ??
        CONNECTOR_DEFAULT_TIMEOUT_MS,
      maxTools:
        values?.[EnvKey.CONNECTOR_MAX_TOOLS_PER_SERVER] ??
        CONNECTOR_MAX_TOOLS_PER_SERVER,
      maxServers:
        values?.[EnvKey.CONNECTOR_MAX_SERVERS_PER_USER] ??
        CONNECTOR_MAX_SERVERS_PER_USER,
    };
  }

  private breakerOpen(id: string): boolean {
    const state = this.breaker.get(id);
    return state != null && state.openUntil > Date.now();
  }

  private recordFailure(id: string): void {
    const state = this.breaker.get(id) ?? { failures: 0, openUntil: 0 };
    state.failures += 1;
    if (state.failures >= BREAKER_THRESHOLD) {
      state.openUntil = Date.now() + BREAKER_COOLDOWN_MS;
      state.failures = 0;
    }
    this.breaker.set(id, state);
  }

  private recordSuccess(id: string): void {
    this.breaker.delete(id);
  }
}

function toView(row: ConnectorRecord, defaultTimeoutMs: number): ConnectorView {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    kind: 'mcp',
    transport: row.transport,
    url: row.url,
    authMode: row.authMode,
    enabled: row.enabled,
    toolAllowList: row.toolAllowList,
    toolDenyList: row.toolDenyList,
    requireConfirm: row.requireConfirm,
    timeoutMs: row.timeoutMs ?? defaultTimeoutMs,
    hasCredential: row.hasCredential,
    status: row.lastStatus,
    lastError: row.lastError,
    lastProbedAt: row.lastProbedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isToolEnabled(row: ConnectorRecord, remoteName: string): boolean {
  if (row.toolDenyList?.includes(remoteName) === true) return false;
  if (row.toolAllowList == null) return true;
  return row.toolAllowList.includes(remoteName);
}

function classifyImportEntry(server: ImportServerEntry):
  | {
      ok: true;
      entry: {
        url: string;
        transport: ConnectorTransport;
        headers?: Record<string, string>;
      };
    }
  | { ok: false; reason: string } {
  const type = server.type?.toLowerCase();
  if (
    type === 'stdio' ||
    type === 'local' ||
    (server.command != null && server.command.length > 0 && server.url == null)
  ) {
    return {
      ok: false,
      reason: 'Lucent only supports remote URL MCP servers.',
    };
  }
  if (server.url == null || server.url.length === 0) {
    return {
      ok: false,
      reason: 'Remote MCP entries need a url.',
    };
  }
  if (parseHttpUrl(server.url) == null) {
    return {
      ok: false,
      reason: 'Connector URL must be http or https.',
    };
  }
  const transport =
    server.transport ?? (type === 'sse' ? 'sse' : 'streamable-http');
  return {
    ok: true,
    entry: {
      url: server.url,
      transport,
      ...(server.headers !== undefined ? { headers: server.headers } : {}),
    },
  };
}

function truncateError(message: string): string {
  if (message.length <= LAST_ERROR_MAX) return message;
  return `${message.slice(0, LAST_ERROR_MAX - 1)}…`;
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username.length > 0 || url.password.length > 0) return null;
    return url;
    // A malformed URL is the validation outcome this function exists to
    // report; the caller turns `null` into VALIDATION_FAILED.
    // eslint-disable-next-line error-handling/no-silent-catch -- parse failure is the return value
  } catch {
    return null;
  }
}

/**
 * Splits a Claude-style import's headers into the bearer token and the rest.
 *
 * The Authorization header becomes the connector's token, because that is
 * where a pasted `mcpServers` document keeps its secret; the remaining headers
 * stay non-secret. Returns a new object instead of deleting a computed key.
 */
function splitAuthorization(headers: Record<string, string>): {
  authorization: string | null;
  rest: Record<string, string>;
} {
  const rest: Record<string, string> = {};
  let authorization: string | null = null;
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'authorization') {
      rest[name] = value;
      continue;
    }
    authorization = value.replace(/^Bearer\s+/i, '');
  }
  return { authorization, rest };
}

function sanitizeSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .slice(0, SLUG_MAX_LENGTH);
  return SLUG_PATTERN.test(slug) ? slug : 'server';
}

function settled<T>(promise: Promise<T>): ResultAsync<T, DomainFailure> {
  return fromPromise(promise, (error: unknown): never => {
    throw error;
  });
}

function missing(): DomainFailure {
  return createDomainFailure({
    kind: 'not_found',
    code: 'RESOURCE_NOT_FOUND',
  });
}

function validation(detail: string): DomainFailure {
  return createDomainFailure({
    kind: 'validation',
    code: 'VALIDATION_FAILED',
    detail,
  });
}
