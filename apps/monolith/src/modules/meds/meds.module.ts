import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ContextModule } from '../context/context.module.js';
import { DoseModule } from '../dose/dose.module.js';
import { MedController } from './adapters/http/med.controller.js';
import { DeleteStock } from './application/use_cases/delete-stock.js';
import { DeleteTaper } from './application/use_cases/delete-taper.js';
import { GetDoseHistory } from './application/use_cases/get-dose-history.js';
import { GetTaper } from './application/use_cases/get-taper.js';
import { ListStock } from './application/use_cases/list-stock.js';
import { SaveStock } from './application/use_cases/save-stock.js';
import { SaveTaper } from './application/use_cases/save-taper.js';
import { MedLookup } from './application/services/med-lookup.js';
import { Meds } from './domain/meds/med-store.js';
import { PrismaMeds } from './infrastructure/persistence/meds.js';

@Module({
  imports: [AuthModule, ContextModule, DoseModule],
  controllers: [MedController],
  providers: [
    PrismaMeds,
    { provide: Meds, useExisting: PrismaMeds },
    MedLookup,
    ListStock,
    SaveStock,
    DeleteStock,
    GetTaper,
    SaveTaper,
    DeleteTaper,
    GetDoseHistory,
  ],
})
export class MedsModule {}
