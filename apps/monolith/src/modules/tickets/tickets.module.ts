import { Module } from '@nestjs/common';

import { LlmRuntimeModule } from '../../llm-runtime/llm-runtime.module.js';
import { PrismaModule } from '../../prisma/index.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RunnerModule } from '../runner/runner.module.js';
import { TicketPassesQueue } from './adapters/queue/passes-queue.js';
import { ReminderDueSource } from './adapters/sources/reminder-due.js';
import { DispatchAssessor } from './application/ports/assessor.js';
import { DispatchTelemetry } from './application/ports/dispatch-telemetry.js';
import { DispatchPolicyReader } from './application/ports/policy-reader.js';
import { ReminderDueIngress } from './application/ports/reminder-due-ingress.js';
import { TicketOutbox } from './application/ports/ticket-outbox.js';
import { WorkerRuntime } from './application/ports/worker-runtime.js';
import { AssignmentDispatcher } from './application/services/assignment-dispatcher.js';
import { AssignmentHealth } from './application/services/assignment-health.js';
import { AgentDispatchEngine } from './application/services/dispatch-engine.js';
import { LlmDispatchAssessor } from './application/services/llm-assessor.js';
import { LlmWorkerRuntime } from './application/services/llm-worker-runtime.js';
import { NotificationTicketOutbox } from './application/services/notification-outbox.js';
import { ObservabilityDispatchTelemetry } from './application/services/observability-telemetry.js';
import { TicketPasses } from './application/services/passes.js';
import { SettingsDispatchPolicyReader } from './infrastructure/persistence/settings-policy-reader.js';
import { AgentDispatchStore } from './domain/store.js';
import { PrismaAgentDispatchStore } from './infrastructure/persistence/prisma-store.js';

@Module({
  imports: [PrismaModule, NotificationsModule, LlmRuntimeModule, RunnerModule],
  providers: [
    PrismaAgentDispatchStore,
    { provide: AgentDispatchStore, useExisting: PrismaAgentDispatchStore },
    SettingsDispatchPolicyReader,
    {
      provide: DispatchPolicyReader,
      useExisting: SettingsDispatchPolicyReader,
    },
    LlmDispatchAssessor,
    { provide: DispatchAssessor, useExisting: LlmDispatchAssessor },
    LlmWorkerRuntime,
    { provide: WorkerRuntime, useExisting: LlmWorkerRuntime },
    NotificationTicketOutbox,
    { provide: TicketOutbox, useExisting: NotificationTicketOutbox },
    ObservabilityDispatchTelemetry,
    { provide: DispatchTelemetry, useExisting: ObservabilityDispatchTelemetry },
    AgentDispatchEngine,
    AssignmentDispatcher,
    AssignmentHealth,
    TicketPasses,
    TicketPassesQueue,
    ReminderDueSource,
    { provide: ReminderDueIngress, useExisting: ReminderDueSource },
  ],
  exports: [TicketPasses, AgentDispatchEngine, ReminderDueIngress],
})
export class TicketsModule {}
