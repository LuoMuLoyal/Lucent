import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RunnerModule } from '../runner/runner.module.js';
import { ConnectorsController } from './adapters/http/connectors.controller.js';
import { SkillsController } from './adapters/http/skills.controller.js';
import { ConnectorService } from './application/connector.service.js';
import { SkillsService } from './application/skills.service.js';
import { McpSessions } from './application/ports/mcp-session.js';
import { ConnectorSecrets } from './application/ports/secrets.js';
import { ConnectorRepository } from './domain/connector.js';
import { SkillRepository } from './domain/skill.js';
import { ConnectorKeyring } from './infrastructure/crypto/connector-secrets.js';
import { McpSessionClient } from './infrastructure/mcp/session.js';
import { PrismaConnectors } from './infrastructure/persistence/connectors.repository.js';
import { PrismaSkills } from './infrastructure/persistence/skills.repository.js';

@Module({
  imports: [AuthModule, RunnerModule],
  controllers: [ConnectorsController, SkillsController],
  providers: [
    PrismaConnectors,
    { provide: ConnectorRepository, useExisting: PrismaConnectors },
    PrismaSkills,
    { provide: SkillRepository, useExisting: PrismaSkills },
    ConnectorKeyring,
    { provide: ConnectorSecrets, useExisting: ConnectorKeyring },
    McpSessionClient,
    { provide: McpSessions, useExisting: McpSessionClient },
    ConnectorService,
    SkillsService,
  ],
  exports: [ConnectorService, SkillsService],
})
export class ConnectorsModule {}
