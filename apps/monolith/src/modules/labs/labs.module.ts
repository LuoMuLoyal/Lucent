import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LabController } from './adapters/http/lab.controller.js';
import { CreateLab } from './application/use_cases/create-lab.js';
import { DeleteLab } from './application/use_cases/delete-lab.js';
import { GetLab } from './application/use_cases/get-lab.js';
import { ListLabTrends } from './application/use_cases/list-lab-trends.js';
import { ListLabs } from './application/use_cases/list-labs.js';
import { UpdateLab } from './application/use_cases/update-lab.js';
import { Labs } from './domain/labs/reports.js';
import { PrismaLabs } from './infrastructure/persistence/labs.js';

@Module({
  imports: [AuthModule],
  controllers: [LabController],
  providers: [
    PrismaLabs,
    { provide: Labs, useExisting: PrismaLabs },
    ListLabs,
    GetLab,
    CreateLab,
    UpdateLab,
    DeleteLab,
    ListLabTrends,
  ],
})
export class LabsModule {}
