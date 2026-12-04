export interface McpToolDescription {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface McpTarget {
  readonly transport: 'streamable-http' | 'sse';
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
}

export type McpListOutcome =
  | { readonly ok: true; readonly tools: readonly McpToolDescription[] }
  | { readonly ok: false; readonly reason: string };

export type McpCallOutcome =
  | { readonly ok: true; readonly content: unknown }
  | { readonly ok: false; readonly reason: string };

/**
 * One remote MCP session.
 *
 * A fresh client per call: the SDK client owns a session id and a streaming
 * body, and pooling those lets one hung request stall the next turn.
 */
export abstract class McpSessions {
  abstract listTools(target: McpTarget): Promise<McpListOutcome>;
  abstract callTool(
    target: McpTarget,
    name: string,
    args: Record<string, unknown>,
  ): Promise<McpCallOutcome>;
}
