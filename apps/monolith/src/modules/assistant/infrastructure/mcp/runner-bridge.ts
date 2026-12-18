import { Injectable } from '@nestjs/common';
import { unwrapResult } from '../../../../common/result/index.js';
import { InvokeForwarder } from '../../../runner/application/services/invoke-forwarder.js';
import { RunnerApprovals } from '../../../runner/application/services/approvals.js';
import { RunnerRegistry } from '../../../runner/application/services/device-registry.js';
import { RunnerSessions } from '../../../runner/application/services/sessions.js';
import { RunnerStickyRouting } from '../../../runner/application/services/sticky-routing.js';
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
      'Run a command on the runner host. Ask-tier runs need a user approval card — never invent approval yourself.',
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
    private readonly sticky: RunnerStickyRouting,
    private readonly registry: RunnerRegistry,
    private readonly invoke: InvokeForwarder,
    private readonly approvals: RunnerApprovals,
  ) {}

  async listServers(userId: string): Promise<readonly ResolvedServer[]> {
    const byId = new Map<string, ResolvedServer>();
    for (const session of this.sessions.listForUser(userId)) {
      byId.set(session.deviceId, this.toServer(session));
    }
    const remote = await this.sticky.listOnlineForUser(userId);
    for (const row of remote) {
      if (byId.has(row.deviceId)) continue;
      byId.set(
        row.deviceId,
        this.toServer({
          deviceId: row.deviceId,
          approvedCapabilities: row.approvedCapabilities,
        }),
      );
    }
    return [...byId.values()];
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
    const command = TOOL_TO_COMMAND[remoteName];
    if (!command) {
      return { ok: false, reason: 'unknown_tool' };
    }

    // Never trust model-supplied approval flags.
    const safeArgs = stripApprovalArgs(args);

    const caps = await this.resolveApprovedCapabilities(userId, connectorId);
    if (!caps) {
      return { ok: false, reason: 'connector_unavailable' };
    }
    if (!caps.includes(command)) {
      return { ok: false, reason: 'forbidden' };
    }

    let params: Record<string, unknown> = { ...safeArgs };
    if (command === 'system.run') {
      const fingerprint =
        typeof safeArgs['planHash'] === 'string'
          ? safeArgs['planHash']
          : RunnerApprovals.fingerprintArgs(remoteName, safeArgs);
      const grant = await this.approvals.takeGrant({
        userId,
        targetId: connectorId,
        toolName: remoteName,
        fingerprint,
      });
      if (grant) {
        params = { ...params, approvalDecision: grant };
      }
    }

    try {
      const view = await unwrapResult(
        this.invoke.invoke({
          userId,
          deviceId: connectorId,
          command,
          params,
        }),
      );
      if (!view.ok) {
        const code = view.error?.code ?? '';
        const message = view.error?.message ?? '';
        if (
          code === 'SYSTEM_RUN_DENIED' &&
          message.includes('approval-required')
        ) {
          const planHash = extractPlanHash(view.result);
          const fingerprint =
            planHash ?? RunnerApprovals.fingerprintArgs(remoteName, safeArgs);
          const summary = summarizeSystemRun(safeArgs);
          const pending = await this.approvals.createPending({
            userId,
            kind: 'runner',
            targetId: connectorId,
            toolName: remoteName,
            fingerprint,
            summary,
            args: safeArgs,
          });
          return {
            ok: false,
            reason: 'confirmation_required',
            approvalId: pending.id,
            fingerprint,
            summary,
          };
        }
        return { ok: false, reason: code || message || 'invoke_failed' };
      }
      return { ok: true, content: view.result ?? { ok: true } };
      // eslint-disable-next-line error-handling/no-silent-catch -- invoke errors map to unavailable envelope
    } catch {
      return { ok: false, reason: 'connector_unavailable' };
    }
  }

  private async resolveApprovedCapabilities(
    userId: string,
    deviceId: string,
  ): Promise<string[] | null> {
    const local = this.sessions
      .listForUser(userId)
      .find((row) => row.deviceId === deviceId);
    if (local) return local.approvedCapabilities;

    const remote = await this.sticky.listOnlineForUser(userId);
    const hit = remote.find((row) => row.deviceId === deviceId);
    if (hit) return hit.approvedCapabilities;

    const online = await this.sticky.isOnline(deviceId);
    if (!online) {
      // Still allow InvokeForwarder to attempt sticky forward for races.
      const devices = await unwrapResult(this.registry.listDevices(userId));
      return (
        devices.find((row) => row.id === deviceId)?.approvedCapabilities ?? null
      );
    }
    const devices = await unwrapResult(this.registry.listDevices(userId));
    return (
      devices.find((row) => row.id === deviceId)?.approvedCapabilities ?? null
    );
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

function stripApprovalArgs(
  args: Record<string, unknown>,
): Record<string, unknown> {
  const next = { ...args };
  delete next['approved'];
  delete next['approvalDecision'];
  delete next['approvalId'];
  return next;
}

function extractPlanHash(result: unknown): string | null {
  if (
    result !== null &&
    typeof result === 'object' &&
    'planHash' in result &&
    typeof result.planHash === 'string'
  ) {
    return (result as { planHash: string }).planHash;
  }
  return null;
}

function summarizeSystemRun(args: Record<string, unknown>): string {
  const command = args['command'];
  if (Array.isArray(command)) {
    return command.map(String).join(' ');
  }
  if (typeof args['rawCommand'] === 'string') {
    return args['rawCommand'];
  }
  return 'system.run';
}
