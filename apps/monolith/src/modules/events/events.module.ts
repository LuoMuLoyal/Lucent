import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/index.js';
import { ProductModule } from '../product/product.module.js';
import { EventsController } from './adapters/http/events.controller.js';
import { CheckInsService } from './application/use_cases/check-ins.js';
import { EventsService } from './application/use_cases/events.js';
import { EventsOwnershipService } from './application/services/ownership.js';
import { EventRepositoryPort } from './application/ports/events.js';
import { PrismaEvents } from './infrastructure/persistence/events.js';

@Module({
  imports: [PrismaModule, ProductModule],
  controllers: [EventsController],
  providers: [
    PrismaEvents,
    {
      provide: EventRepositoryPort,
      useExisting: PrismaEvents,
    },
    EventsService,
    CheckInsService,
    EventsOwnershipService,
  ],
  exports: [EventsOwnershipService],
})
export class EventsModule {}
