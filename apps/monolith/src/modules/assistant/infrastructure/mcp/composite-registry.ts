import { Injectable } from '@nestjs/common';
import {
  ExternalMcpPort,
  type RemoteToolCallResult,
  type RemoteToolDescriptor,
  type ResolvedServer,
} from '../../application/ports/external-mcp.js';
import { McpConnectorRegistry } from './registry.js';
import { RunnerMcpBridge } from './runner-bridge.js';

/**
 * Merges remote MCP connectors with online lucent-runner devices so the
 * assistant (and tickets, when wired) share one ExternalMcpPort.
 */
@Injectable()
export class CompositeExternalMcp extends ExternalMcpPort {
  constructor(
    private readonly connectors: McpConnectorRegistry,
    private readonly runners: RunnerMcpBridge,
  ) {
    super();
  }

  async listServers(userId: string): Promise<readonly ResolvedServer[]> {
    const [remote, local] = await Promise.all([
      this.connectors.listServers(userId),
      this.runners.listServers(userId),
    ]);
    return [...remote, ...local];
  }

  async findBySlug(
    userId: string,
    slug: string,
  ): Promise<ResolvedServer | null> {
    if (slug.startsWith('runner_')) {
      return this.runners.findBySlug(userId, slug);
    }
    const remote = await this.connectors.findBySlug(userId, slug);
    if (remote != null) return remote;
    return this.runners.findBySlug(userId, slug);
  }

  async listTools(
    userId: string,
    connectorId: string,
  ): Promise<readonly RemoteToolDescriptor[]> {
    const servers = await this.listServers(userId);
    return (
      servers.find((server) => server.connectorId === connectorId)?.tools ?? []
    );
  }

  async callTool(
    userId: string,
    connectorId: string,
    remoteName: string,
    args: Record<string, unknown>,
  ): Promise<RemoteToolCallResult> {
    const runners = await this.runners.listServers(userId);
    if (runners.some((server) => server.connectorId === connectorId)) {
      return this.runners.callTool(userId, connectorId, remoteName, args);
    }
    return this.connectors.callTool(userId, connectorId, remoteName, args);
  }
}
