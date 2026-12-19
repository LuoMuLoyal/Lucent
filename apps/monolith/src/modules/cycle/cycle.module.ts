import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CycleController } from './adapters/http/cycle.controller.js';
import { CreateCycle } from './application/use_cases/create-cycle.js';
import { DeleteCycle } from './application/use_cases/delete-cycle.js';
import { GetCycle } from './application/use_cases/get-cycle.js';
import { ListCycle } from './application/use_cases/list-cycle.js';
import { UpdateCycle } from './application/use_cases/update-cycle.js';
import { Cycles } from './domain/cycle/events.js';
import { PrismaCycles } from './infrastructure/persistence/cycles.js';

@Module({
  imports: [AuthModule],
  controllers: [CycleController],
  providers: [
    PrismaCycles,
    { provide: Cycles, useExisting: PrismaCycles },
    ListCycle,
    GetCycle,
    CreateCycle,
    UpdateCycle,
    DeleteCycle,
  ],
})
export class CycleModule {}
