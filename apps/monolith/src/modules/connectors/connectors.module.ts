import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RunnerModule } from '../runner/runner.module.js';
import { ConnectorsController } from './adapters/http/connectors.controller.js';
import { ConnectorService } from './application/connector.service.js';
import { McpSessions } from './application/ports/mcp-session.js';
import { ConnectorSecrets } from './application/ports/secrets.js';
import { ConnectorRepository } from './domain/connector.js';
import { ConnectorKeyring } from './infrastructure/crypto/connector-secrets.js';
import { McpSessionClient } from './infrastructure/mcp/session.js';
import { PrismaConnectors } from './infrastructure/persistence/connectors.repository.js';

@Module({
  imports: [AuthModule, RunnerModule],
  controllers: [ConnectorsController],
  providers: [
    PrismaConnectors,
    { provide: ConnectorRepository, useExisting: PrismaConnectors },
    ConnectorKeyring,
    { provide: ConnectorSecrets, useExisting: ConnectorKeyring },
    McpSessionClient,
    { provide: McpSessions, useExisting: McpSessionClient },
    ConnectorService,
  ],
  exports: [ConnectorService],
})
export class ConnectorsModule {}
