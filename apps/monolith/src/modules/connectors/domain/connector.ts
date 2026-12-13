/**
 * User-installed MCP connector (ADR-0024 domain).
 *
 * No Prisma, no HTTP. Records are the shape the repository returns; the
 * application layer decides what may cross the wire.
 */

export const CONNECTOR_STATUSES = [
  'ready',
  'unreachable',
  'auth_expired',
  'needs_auth',
] as const;

export type ConnectorStatus = (typeof CONNECTOR_STATUSES)[number];

export type ConnectorTransport = 'streamable-http' | 'sse';
export type ConnectorAuthMode = 'none' | 'token' | 'oauth';
export type ConnectorTokenIn = 'header' | 'query';

export interface ConnectorRecord {
  readonly id: string;
  readonly userId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly transport: ConnectorTransport;
  readonly url: string;
  readonly staticHeaders: Readonly<Record<string, string>>;
  readonly authMode: ConnectorAuthMode;
  readonly tokenIn: ConnectorTokenIn;
  readonly tokenName: string;
  readonly enabled: boolean;
  readonly toolAllowList: readonly string[] | null;
  readonly toolDenyList: readonly string[] | null;
  readonly requireConfirm: boolean;
  readonly timeoutMs: number | null;
  readonly oauthAuthorizationUrl: string | null;
  readonly oauthTokenUrl: string | null;
  readonly oauthClientId: string | null;
  readonly oauthScopes: readonly string[];
  readonly oauthResource: string | null;
  readonly lastStatus: ConnectorStatus;
  readonly lastError: string | null;
  readonly lastProbedAt: Date | null;
  readonly hasCredential: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CredentialRecord {
  readonly cipher: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
  readonly refreshCipher: Buffer | null;
  readonly refreshIv: Buffer | null;
  readonly refreshTag: Buffer | null;
  readonly expiresAt: Date | null;
  readonly scopes: readonly string[];
}

export interface CachedToolRecord {
  readonly remoteName: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly hash: string;
  readonly fetchedAt: Date;
}

export interface ConnectorWrite {
  readonly userId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly transport: ConnectorTransport;
  readonly url: string;
  readonly staticHeaders: Record<string, string> | null;
  readonly authMode: ConnectorAuthMode;
  readonly tokenIn: ConnectorTokenIn;
  readonly tokenName: string;
  readonly toolAllowList: readonly string[] | null;
  readonly toolDenyList: readonly string[] | null;
  readonly requireConfirm: boolean;
  readonly timeoutMs: number | null;
  readonly oauthAuthorizationUrl: string | null;
  readonly oauthTokenUrl: string | null;
  readonly oauthClientId: string | null;
  readonly oauthScopes: readonly string[];
  readonly oauthResource: string | null;
  readonly lastStatus?: ConnectorStatus;
}

export interface CredentialWrite {
  readonly cipher: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
  readonly refreshCipher?: Buffer | null;
  readonly refreshIv?: Buffer | null;
  readonly refreshTag?: Buffer | null;
  readonly expiresAt?: Date | null;
  readonly scopes?: readonly string[];
}

export interface ConnectorPatch {
  readonly displayName?: string | undefined;
  readonly enabled?: boolean | undefined;
  readonly toolAllowList?: readonly string[] | null | undefined;
  readonly toolDenyList?: readonly string[] | null | undefined;
  readonly requireConfirm?: boolean | undefined;
  readonly lastStatus?: ConnectorStatus | undefined;
  readonly lastError?: string | null | undefined;
  readonly lastProbedAt?: Date | null | undefined;
  readonly url?: string | undefined;
  readonly transport?: ConnectorTransport | undefined;
  readonly timeoutMs?: number | null | undefined;
}

export class ConnectorSlugConflict extends Error {
  constructor() {
    super('connector_slug_conflict');
  }
}

export abstract class ConnectorRepository {
  abstract list(userId: string, limit: number): Promise<ConnectorRecord[]>;
  abstract listEnabled(
    userId: string,
    limit: number,
  ): Promise<ConnectorRecord[]>;
  abstract count(userId: string): Promise<number>;
  abstract findOwned(
    userId: string,
    id: string,
  ): Promise<ConnectorRecord | null>;
  abstract findBySlug(
    userId: string,
    slug: string,
  ): Promise<ConnectorRecord | null>;
  abstract create(input: ConnectorWrite): Promise<ConnectorRecord>;
  abstract update(
    userId: string,
    id: string,
    patch: ConnectorPatch,
  ): Promise<ConnectorRecord | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
  abstract writeCredential(
    connectorId: string,
    credential: CredentialWrite,
  ): Promise<void>;
  abstract readCredential(
    connectorId: string,
  ): Promise<CredentialRecord | null>;
  abstract replaceTools(
    connectorId: string,
    tools: readonly CachedToolRecord[],
  ): Promise<void>;
  abstract listTools(connectorId: string): Promise<CachedToolRecord[]>;
}
