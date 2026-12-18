import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RunnerController } from './adapters/http/devices.controller.js';
import { RunnerWsGateway } from './adapters/ws/session.gateway.js';
import { RedisModule } from '../../common/redis/redis.module.js';
import { RunnerApprovals } from './application/services/approvals.js';
import { RunnerRegistry } from './application/services/device-registry.js';
import { InvokeForwarder } from './application/services/invoke-forwarder.js';
import { RunnerSessions } from './application/services/sessions.js';
import { RunnerStickyRouting } from './application/services/sticky-routing.js';
import { RunnerStore } from './application/ports/device-store.js';
import { PrismaRunners } from './infrastructure/persistence/devices.js';

@Module({
  imports: [AuthModule, RedisModule],
  controllers: [RunnerController],
  providers: [
    PrismaRunners,
    { provide: RunnerStore, useExisting: PrismaRunners },
    RunnerRegistry,
    RunnerSessions,
    RunnerStickyRouting,
    RunnerApprovals,
    InvokeForwarder,
    RunnerWsGateway,
  ],
  exports: [
    RunnerRegistry,
    RunnerSessions,
    InvokeForwarder,
    RunnerStickyRouting,
    RunnerApprovals,
  ],
})
export class RunnerModule {}
