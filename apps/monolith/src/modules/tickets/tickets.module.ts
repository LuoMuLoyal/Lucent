import { Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/index.js';
import { TicketPassesQueue } from './adapters/queue/passes-queue.js';
import { TicketPasses } from './application/passes.js';
import { AgentDispatchEngine } from './domain/engine.js';
import { AgentDispatchStore } from './domain/store.js';
import { PrismaAgentDispatchStore } from './infrastructure/persistence/prisma-store.js';

@Module({
  imports: [PrismaModule],
  providers: [
    PrismaAgentDispatchStore,
    { provide: AgentDispatchStore, useExisting: PrismaAgentDispatchStore },
    {
      provide: AgentDispatchEngine,
      useFactory: (store: AgentDispatchStore) => new AgentDispatchEngine(store),
      inject: [AgentDispatchStore],
    },
    TicketPasses,
    TicketPassesQueue,
  ],
  exports: [TicketPasses, AgentDispatchEngine],
})
export class TicketsModule {}
