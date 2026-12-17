import { Injectable } from '@nestjs/common';
import { unwrapResult } from '../../../../common/result/index.js';
import { InvokeForwarder } from '../../../runner/application/services/invoke-forwarder.js';
import { RunnerSessions } from '../../../runner/application/services/sessions.js';
import type {
  RemoteToolCallResult,
  RemoteToolDescriptor,
  ResolvedServer,
} from '../../application/ports/external-mcp.js';

/** Maps assistant-facing remote tool names ↔ runner capability ids. */
const TOOL_TO_COMMAND: Readonly<Record<string, string>> = {
  dir_list: 'dir.list',
  file_fetch: 'file.fetch',
  file_stat: 'file.stat',
  file_write: 'file.write',
  system_run: 'system.run',
  system_which: 'system.which',
  mcp_tools_call: 'mcp.tools.call',
};

const COMMAND_TO_TOOL: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(TOOL_TO_COMMAND).map(([tool, command]) => [command, tool]),
);

const TOOL_META: Readonly<
  Record<string, { description: string; inputSchema: Record<string, unknown> }>
> = {
  dir_list: {
    description: 'List files in the runner workspace directory.',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative or absolute path (default ".")',
        },
      },
    },
  },
  file_fetch: {
    description: 'Read a file from the runner workspace (base64 or text).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        maxBytes: { type: 'integer' },
      },
      required: ['path'],
    },
  },
  file_stat: {
    description: 'Stat a path in the runner workspace.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
  },
  file_write: {
    description: 'Write base64 content to a path in the runner workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        contentBase64: { type: 'string' },
        overwrite: { type: 'boolean' },
        createParents: { type: 'boolean' },
      },
      required: ['path', 'contentBase64'],
    },
  },
  system_run: {
    description:
      'Run a command on the runner host. May require approval (retry with approved=true and the same argv).',
    inputSchema: {
      type: 'object',
      properties: {
        command: {
          type: 'array',
          items: { type: 'string' },
          description: 'argv',
        },
        cwd: { type: 'string' },
        timeoutMs: { type: 'integer' },
        approved: {
          type: 'boolean',
          description: 'Set true after user approved this plan',
        },
        approvalDecision: {
          type: 'string',
          description: 'allow-once | allow-always | deny',
        },
      },
      required: ['command'],
    },
  },
  system_which: {
    description: 'Resolve an executable on the runner PATH.',
    inputSchema: {
      type: 'object',
      properties: { binary: { type: 'string' } },
      required: ['binary'],
    },
  },
  mcp_tools_call: {
    description:
      'Call a tool on a local stdio MCP server hosted by the runner.',
    inputSchema: {
      type: 'object',
      properties: {
        server: { type: 'string' },
        tool: { type: 'string' },
        arguments: { type: 'object' },
      },
      required: ['server', 'tool'],
    },
  },
};

/**
 * Presents online lucent-runner devices as ExternalMcp-shaped servers so the
 * assistant reuses the connector tool pipeline (list / load / call).
 */
@Injectable()
export class RunnerMcpBridge {
  constructor(
    private readonly sessions: RunnerSessions,
    private readonly invoke: InvokeForwarder,
  ) {}

  listServers(userId: string): Promise<readonly ResolvedServer[]> {
    const online = this.sessions.listForUser(userId);
    return Promise.resolve(online.map((session) => this.toServer(session)));
  }

  async findBySlug(
    userId: string,
    slug: string,
  ): Promise<ResolvedServer | null> {
    const servers = await this.listServers(userId);
    return servers.find((server) => server.slug === slug) ?? null;
  }

  async callTool(
    userId: string,
    connectorId: string,
    remoteName: string,
    args: Record<string, unknown>,
  ): Promise<RemoteToolCallResult> {
    const session = this.sessions
      .listForUser(userId)
      .find((row) => row.deviceId === connectorId);
    if (!session) {
      return { ok: false, reason: 'connector_unavailable' };
    }
    const command = TOOL_TO_COMMAND[remoteName];
    if (!command) {
      return { ok: false, reason: 'unknown_tool' };
    }
    if (!session.approvedCapabilities.includes(command)) {
      return { ok: false, reason: 'forbidden' };
    }

    try {
      const view = await unwrapResult(
        this.invoke.invoke({
          userId,
          deviceId: connectorId,
          command,
          params: args,
        }),
      );
      if (!view.ok) {
        const code = view.error?.code ?? '';
        const message = view.error?.message ?? '';
        if (
          code === 'SYSTEM_RUN_DENIED' &&
          message.includes('approval-required')
        ) {
          return { ok: false, reason: 'confirmation_required' };
        }
        return { ok: false, reason: code || message || 'invoke_failed' };
      }
      return { ok: true, content: view.result ?? { ok: true } };
      // eslint-disable-next-line error-handling/no-silent-catch -- invoke errors map to unavailable envelope
    } catch {
      return { ok: false, reason: 'connector_unavailable' };
    }
  }

  private toServer(session: {
    deviceId: string;
    approvedCapabilities: string[];
  }): ResolvedServer {
    const tools: RemoteToolDescriptor[] = [];
    for (const capability of session.approvedCapabilities) {
      const remoteName = COMMAND_TO_TOOL[capability];
      if (!remoteName) continue;
      const meta = TOOL_META[remoteName];
      if (!meta) continue;
      tools.push({
        name: remoteName,
        description: meta.description,
        inputSchema: meta.inputSchema,
      });
    }
    return {
      connectorId: session.deviceId,
      slug: runnerSlug(session.deviceId),
      displayName: `Runner ${session.deviceId.slice(0, 8)}`,
      status: 'ready',
      timeoutMs: 60_000,
      tools,
      requireConfirm: false,
    };
  }
}

export function runnerSlug(deviceId: string): string {
  return `runner_${deviceId.replaceAll('-', '').slice(0, 12)}`;
}
