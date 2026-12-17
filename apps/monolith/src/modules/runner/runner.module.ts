import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RunnerController } from './adapters/http/runner.controller.js';
import { RunnerWsGateway } from './adapters/ws/runner-ws.gateway.js';
import { RunnerRegistry } from './application/services/runner-registry.js';
import { RunnerSessions } from './application/services/runner-sessions.js';
import { RunnerStore } from './application/ports/runner-store.js';
import { PrismaRunners } from './infrastructure/persistence/runners.js';

@Module({
  imports: [AuthModule],
  controllers: [RunnerController],
  providers: [
    PrismaRunners,
    { provide: RunnerStore, useExisting: PrismaRunners },
    RunnerRegistry,
    RunnerSessions,
    RunnerWsGateway,
  ],
  exports: [RunnerRegistry, RunnerSessions],
})
export class RunnerModule {}
