import { Module } from '@nestjs/common';
import { ContextModule } from '../context/context.module.js';
import { ProductModule } from '../product/product.module.js';
import { RecordModule } from '../record/record.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { ClinicSummaryController } from './adapters/http/summary.controller.js';
import { ClinicSummaryPdfQueueService } from './adapters/queue/clinic-summary-pdf.js';
import { ClinicSummaryService } from './application/use_cases/build-clinic-summary.js';
import { ShareService } from './application/use_cases/clinic-summary-shares.js';
import { CLINIC_SUMMARY_PDF } from './application/ports/clinic-summary-pdf.js';
import { ClinicSummaryPdfService } from './infrastructure/pdf/document.js';
import { CLINIC_SUMMARY_PROVIDERS } from './infrastructure/persistence/clinic-summary.js';

@Module({
  imports: [ReportsModule, RecordModule, ContextModule, ProductModule],
  controllers: [ClinicSummaryController],
  providers: [
    ClinicSummaryService,
    ClinicSummaryPdfQueueService,
    ClinicSummaryPdfService,
    ShareService,
    ...CLINIC_SUMMARY_PROVIDERS,
    {
      provide: CLINIC_SUMMARY_PDF,
      useExisting: ClinicSummaryPdfService,
    },
  ],
})
export class ClinicModule {}
