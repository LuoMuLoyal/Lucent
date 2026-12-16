/**
 * One-time authorization attempt for browser / device / manual OAuth.
 *
 * Only the SHA-256 hash of the opaque state is stored in clear; PKCE verifier
 * and device code live in the sealed secret box. Rows are bound to the user
 * who started them and consumed atomically.
 */
import type { StoredCursor } from '../provider/provider.js';

export const OAUTH_FLOW_TYPES = ['browser', 'device', 'manual'] as const;
export type OAuthFlowType = (typeof OAUTH_FLOW_TYPES)[number];

export const OAUTH_ATTEMPT_STATUSES = [
  'pending',
  'completed',
  'failed',
  'cancelled',
  'expired',
] as const;
export type OAuthAttemptStatus = (typeof OAUTH_ATTEMPT_STATUSES)[number];

export interface OAuthStateRecord {
  readonly id: string;
  readonly userId: string;
  readonly providerId: string;
  readonly connectionId: string;
  readonly flowType: OAuthFlowType;
  readonly status: OAuthAttemptStatus;
  readonly stateHash: string | null;
  readonly redirectUri: string | null;
  readonly scopes: readonly string[];
  readonly authorizationUrl: string | null;
  readonly verificationUri: string | null;
  readonly userCode: string | null;
  readonly intervalSeconds: number | null;
  readonly sealedSecret: {
    readonly cipher: Buffer;
    readonly iv: Buffer;
    readonly tag: Buffer;
  } | null;
  readonly errorCode: string | null;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface OAuthStateWrite {
  readonly id: string;
  readonly userId: string;
  readonly providerId: string;
  readonly connectionId: string;
  readonly flowType: OAuthFlowType;
  readonly stateHash: string | null;
  readonly redirectUri: string | null;
  readonly scopes: readonly string[];
  readonly authorizationUrl: string | null;
  readonly verificationUri: string | null;
  readonly userCode: string | null;
  readonly intervalSeconds: number | null;
  readonly sealedSecret: {
    readonly cipher: Buffer;
    readonly iv: Buffer;
    readonly tag: Buffer;
  } | null;
  readonly expiresAt: Date;
}

export interface OAuthStatePatch {
  readonly status?: OAuthAttemptStatus;
  readonly authorizationUrl?: string | null;
  readonly verificationUri?: string | null;
  readonly userCode?: string | null;
  readonly intervalSeconds?: number | null;
  readonly errorCode?: string | null;
  readonly usedAt?: Date | null;
  readonly sealedSecret?: {
    readonly cipher: Buffer;
    readonly iv: Buffer;
    readonly tag: Buffer;
  } | null;
}

export abstract class OAuthStateRepository {
  abstract create(input: OAuthStateWrite): Promise<OAuthStateRecord>;
  abstract findOwnedAttempt(
    userId: string,
    id: string,
  ): Promise<OAuthStateRecord | null>;
  abstract findByStateHash(stateHash: string): Promise<OAuthStateRecord | null>;
  /** Atomically flips a pending row to used/completed; null if already used. */
  abstract consume(
    id: string,
    status: OAuthAttemptStatus,
  ): Promise<OAuthStateRecord | null>;
  abstract update(
    id: string,
    patch: OAuthStatePatch,
  ): Promise<OAuthStateRecord | null>;
  abstract deleteExpired(before: Date): Promise<number>;
  abstract listByConnection(
    userId: string,
    connectionId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<OAuthStateRecord[]>;
}
