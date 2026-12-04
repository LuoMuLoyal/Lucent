import { Injectable } from '@nestjs/common';
import { ConnectorService } from '../../../connectors/index.js';
import {
  ExternalMcpPort,
  type RemoteToolCallResult,
  type RemoteToolDescriptor,
  type ResolvedServer,
} from '../../application/ports/external-mcp.js';

/**
 * The user's connectors, as the assistant runtime sees them.
 *
 * The HTTP session and the credential stay in the connectors module. This
 * class only adapts that module onto {@link ExternalMcpPort} so the agent
 * graph does not import another context's application service by accident
 * at every call site.
 */
@Injectable()
export class McpConnectorRegistry extends ExternalMcpPort {
  constructor(private readonly connectors: ConnectorService) {
    super();
  }

  async listServers(userId: string): Promise<readonly ResolvedServer[]> {
    return this.connectors.listRuntime(userId);
  }

  async findBySlug(
    userId: string,
    slug: string,
  ): Promise<ResolvedServer | null> {
    return this.connectors.findRuntime(userId, slug);
  }

  async listTools(
    userId: string,
    connectorId: string,
  ): Promise<readonly RemoteToolDescriptor[]> {
    const servers = await this.connectors.listRuntime(userId);
    return (
      servers.find((server) => server.connectorId === connectorId)?.tools ?? []
    );
  }

  callTool(
    userId: string,
    connectorId: string,
    remoteName: string,
    args: Record<string, unknown>,
  ): Promise<RemoteToolCallResult> {
    return this.connectors.callRuntime(userId, connectorId, remoteName, args);
  }
}
