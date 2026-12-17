import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RunnerController } from './adapters/http/runner.controller.js';
import { RunnerRegistry } from './application/services/runner-registry.js';
import { RunnerStore } from './application/ports/runner-store.js';
import { PrismaRunners } from './infrastructure/persistence/runners.js';

@Module({
  imports: [AuthModule],
  controllers: [RunnerController],
  providers: [
    PrismaRunners,
    { provide: RunnerStore, useExisting: PrismaRunners },
    RunnerRegistry,
  ],
  exports: [RunnerRegistry],
})
export class RunnerModule {}
