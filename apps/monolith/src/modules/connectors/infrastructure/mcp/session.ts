import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Injectable, Logger } from '@nestjs/common';
import {
  McpSessions,
  type McpCallOutcome,
  type McpListOutcome,
  type McpTarget,
  type McpToolDescription,
} from '../../application/ports/mcp-session.js';

const MAX_ERROR_LOG_CHARS = 300;

/**
 * Opens one MCP client, runs `run`, and always closes it.
 *
 * Failures become `{ ok: false }`. A down remote server is availability, not
 * a failed assistant turn.
 */
@Injectable()
export class McpSessionClient extends McpSessions {
  private readonly logger = new Logger(McpSessionClient.name);

  async listTools(target: McpTarget): Promise<McpListOutcome> {
    const outcome = await this.withClient(target, async (client) => {
      const result = await client.listTools();
      return result.tools.map((tool): McpToolDescription => ({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema,
      }));
    });
    if (!outcome.ok) return outcome;
    return { ok: true, tools: outcome.value };
  }

  async callTool(
    target: McpTarget,
    name: string,
    args: Record<string, unknown>,
  ): Promise<McpCallOutcome> {
    const outcome = await this.withClient(target, async (client) =>
      client.callTool({ name, arguments: args }),
    );
    if (!outcome.ok) return outcome;
    const result = outcome.value as { isError?: boolean; content?: unknown };
    if (result.isError === true) {
      return { ok: true, content: { isError: true, content: result.content } };
    }
    return { ok: true, content: result.content };
  }

  private async withClient<T>(
    target: McpTarget,
    run: (client: Client) => Promise<T>,
  ): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, target.timeoutMs);
    timer.unref();

    const client = new Client({ name: 'lucent', version: '1.0.0' });
    try {
      const url = new URL(target.url);
      const headers = { ...target.headers };
      const requestInit: RequestInit = {
        headers,
        signal: controller.signal,
      };
      const transport =
        target.transport === 'sse'
          ? // SSE is deprecated upstream but still spoken by servers that have
            // not migrated; Streamable HTTP is the default path.
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- legacy SSE-only servers
            new SSEClientTransport(url, {
              requestInit,
              eventSourceInit: { headers } as EventSourceInit,
            })
          : new StreamableHTTPClientTransport(url, { requestInit });
      await client.connect(transport);
      return { ok: true, value: await run(client) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const detail =
        message.length > MAX_ERROR_LOG_CHARS
          ? `${message.slice(0, MAX_ERROR_LOG_CHARS)}…`
          : message;
      this.logger.warn(`MCP call failed: ${detail}`);
      return { ok: false, reason: detail };
    } finally {
      clearTimeout(timer);
      await client.close().catch(() => undefined);
    }
  }
}
