/**
 * External MCP client port (ADR-0024 `application/ports`).
 *
 * The runtime needs every server the user has attached, plus the ability to
 * call one tool on one of them. `connectorId` is never an authorization
 * boundary by itself: every method also takes `userId`, and a connector that
 * belongs to someone else is the same outcome as one that does not exist.
 *
 * A down, expired, or unknown server is an availability condition. Methods
 * return an outcome so the caller can show "unavailable" instead of aborting
 * the turn.
 */

/** One tool the remote server advertises. */
export interface RemoteToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface ResolvedServer {
  readonly connectorId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly status: 'ready' | 'unreachable' | 'auth_expired' | 'needs_auth';
  readonly timeoutMs: number;
  readonly tools: readonly RemoteToolDescriptor[];
  readonly requireConfirm: boolean;
}

/** Discriminated outcome for a remote call. */
export type RemoteToolCallResult =
  | { readonly ok: true; readonly content: unknown }
  | {
      readonly ok: false;
      readonly reason: string;
      /** Server-issued pending approval id when reason is confirmation_required. */
      readonly approvalId?: string;
      readonly fingerprint?: string;
      readonly summary?: string;
    };

/** DI token; a string so a Nest resolution error names the port readably. */
export const ASSISTANT_EXTERNAL_MCP = 'ASSISTANT_EXTERNAL_MCP';

/** What the assistant runtime needs from the user's remote MCP servers. */
export abstract class ExternalMcpPort {
  abstract listServers(userId: string): Promise<readonly ResolvedServer[]>;
  abstract findBySlug(
    userId: string,
    slug: string,
  ): Promise<ResolvedServer | null>;
  abstract listTools(
    userId: string,
    connectorId: string,
  ): Promise<readonly RemoteToolDescriptor[]>;
  abstract callTool(
    userId: string,
    connectorId: string,
    remoteName: string,
    args: Record<string, unknown>,
  ): Promise<RemoteToolCallResult>;
}
