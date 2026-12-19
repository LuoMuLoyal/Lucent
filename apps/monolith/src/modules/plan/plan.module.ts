import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PlanController } from './adapters/http/plan.controller.js';
import { CreatePlan } from './application/use_cases/create-plan.js';
import { DeletePlan } from './application/use_cases/delete-plan.js';
import { GetPlan } from './application/use_cases/get-plan.js';
import { ListPlans } from './application/use_cases/list-plans.js';
import { UpdatePlan } from './application/use_cases/update-plan.js';
import { Plans } from './domain/plan/plans.js';
import { PrismaPlans } from './infrastructure/persistence/plans.js';

@Module({
  imports: [AuthModule],
  controllers: [PlanController],
  providers: [
    PrismaPlans,
    { provide: Plans, useExisting: PrismaPlans },
    ListPlans,
    GetPlan,
    CreatePlan,
    UpdatePlan,
    DeletePlan,
  ],
})
export class PlanModule {}
