import { Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/index.js';
import { TicketPassesQueue } from './adapters/queue/passes-queue.js';
import { ReminderDueSource } from './adapters/sources/reminder-due.js';
import { DispatchAssessor } from './application/ports/assessor.js';
import { DispatchPolicyReader } from './application/ports/policy-reader.js';
import { ReminderDueIngress } from './application/ports/reminder-due-ingress.js';
import { AgentDispatchEngine } from './application/services/dispatch-engine.js';
import { DefaultDispatchPolicyReader } from './application/services/default-policy-reader.js';
import { TicketPasses } from './application/services/passes.js';
import { RuleDispatchAssessor } from './application/services/rule-assessor.js';
import { AgentDispatchStore } from './domain/store.js';
import { PrismaAgentDispatchStore } from './infrastructure/persistence/prisma-store.js';

@Module({
  imports: [PrismaModule],
  providers: [
    PrismaAgentDispatchStore,
    { provide: AgentDispatchStore, useExisting: PrismaAgentDispatchStore },
    DefaultDispatchPolicyReader,
    { provide: DispatchPolicyReader, useExisting: DefaultDispatchPolicyReader },
    RuleDispatchAssessor,
    { provide: DispatchAssessor, useExisting: RuleDispatchAssessor },
    AgentDispatchEngine,
    TicketPasses,
    TicketPassesQueue,
    ReminderDueSource,
    { provide: ReminderDueIngress, useExisting: ReminderDueSource },
  ],
  exports: [TicketPasses, AgentDispatchEngine, ReminderDueIngress],
})
export class TicketsModule {}
