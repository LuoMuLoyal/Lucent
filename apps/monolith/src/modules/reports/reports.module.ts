import { Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module.js';
import { RecordModule } from '../record/record.module.js';
import { HealthEventsModule } from '../health-events/health-events.module.js';
import { LlmCommonModule } from '../../common/index.js';
import { LlmRuntimeModule } from '../../llm-runtime/llm-runtime.module.js';
import { MedicinesModule } from '../medicines/medicines.module.js';
import { DoseModule } from '../dose/dose.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ContextModule } from '../context/context.module.js';
import { ReminderModule } from '../reminder/reminder.module.js';
import { ProductModule } from '../product/product.module.js';
import { ReportsAiSummaryContextService } from './application/read_models/ai-summary/summary-context.js';

import { ReportsLlmSummaryCopyService } from './application/services/summary-copy.js';

import { ReportsAiSummaryGeneratorService } from './infrastructure/llm/summary-generator.js';

import { ReportsAiSummaryService } from './application/use_cases/generate-report-summary.js';

import { ReportSummaryQueueService } from './adapters/queue/summary.js';
import { ClinicSummaryService } from './application/use_cases/build-clinic-summary.js';

import { ClinicSummaryPdfQueueService } from './adapters/queue/clinic-summary-pdf.js';

import { ClinicSummaryPdfService } from './infrastructure/pdf/document.js';
import { ShareService } from './application/use_cases/clinic-summary-shares.js';
import { ReportsComputationService } from './application/read_models/dashboard/dashboard-computation.js';

import { ReportsContextService } from './adapters/acl/dashboard-context.js';

import { ReportsPresenterService } from './application/read_models/dashboard/dashboard-presenter.js';

import { ReportsService } from './application/use_cases/get-dashboard.js';
import { RecordInsightFeedbackUseCase } from './application/use_cases/record-insight-feedback.js';
import { ReportInsightFeedbackStore } from './application/ports/insight-feedback.js';
import { PrismaReportInsightFeedbackStore } from './infrastructure/persistence/insight-feedback.js';
import { ReportsCacheInvalidationQueueService } from './adapters/queue/cache-invalidation.js';
import { REPORTS_CACHE_INVALIDATION } from './application/ports/cache-invalidation-events.js';
import { EventReviewService } from './application/read_models/event-review/review.js';
import { EventReviewFactsService } from './application/read_models/event-review/facts.js';
import { EventReviewChangesService } from './application/read_models/event-review/changes.js';
import { EventReviewActionsService } from './application/read_models/event-review/actions.js';
import { EventReviewNextStepService } from './application/read_models/event-review/next-step.js';
import { ReportsController } from './adapters/http/controllers/reports.controller.js';
import { ClinicSummaryController } from './adapters/http/controllers/clinic-summary.controller.js';
import { EventReviewController } from './adapters/http/controllers/event-review.controller.js';
import { IReportSummaryReader } from './application/ports/report-summary-reader.js';
import { REPORT_DASHBOARD_CONTEXT } from './application/ports/dashboard.js';
import { REPORT_SUMMARY_GENERATOR } from './application/ports/summary.js';
import { CLINIC_SUMMARY_PDF } from './application/ports/clinic-summary-pdf.js';
import { CLINIC_SUMMARY_PROVIDERS } from './infrastructure/persistence/clinic-summary.js';

@Module({
  imports: [
    LlmRuntimeModule,
    LlmCommonModule,
    AssistantModule,
    RecordModule,
    HealthEventsModule,
    MedicinesModule,
    DoseModule,
    SettingsModule,
    ContextModule,
    ReminderModule,
    ProductModule,
  ],
  controllers: [
    ReportsController,
    ClinicSummaryController,
    EventReviewController,
  ],
  providers: [
    ReportsAiSummaryContextService,
    ReportsLlmSummaryCopyService,
    ReportsAiSummaryGeneratorService,
    ReportsAiSummaryService,
    ReportSummaryQueueService,
    ClinicSummaryService,
    ClinicSummaryPdfQueueService,
    ClinicSummaryPdfService,
    ShareService,
    ReportsComputationService,
    ReportsContextService,
    ReportsPresenterService,
    ReportsService,
    RecordInsightFeedbackUseCase,
    PrismaReportInsightFeedbackStore,
    {
      provide: ReportInsightFeedbackStore,
      useExisting: PrismaReportInsightFeedbackStore,
    },
    EventReviewService,
    EventReviewFactsService,
    EventReviewChangesService,
    EventReviewActionsService,
    EventReviewNextStepService,
    ReportsCacheInvalidationQueueService,
    {
      provide: REPORTS_CACHE_INVALIDATION,
      useExisting: ReportsCacheInvalidationQueueService,
    },
    ...CLINIC_SUMMARY_PROVIDERS,
    {
      provide: REPORT_DASHBOARD_CONTEXT,
      useExisting: ReportsContextService,
    },
    {
      provide: CLINIC_SUMMARY_PDF,
      useExisting: ClinicSummaryPdfService,
    },
    {
      provide: REPORT_SUMMARY_GENERATOR,
      useExisting: ReportsAiSummaryGeneratorService,
    },
    { provide: IReportSummaryReader, useExisting: ReportsAiSummaryService },
  ],

  exports: [
    ReportsService,
    ReportsAiSummaryService,
    EventReviewService,
    IReportSummaryReader,
  ],
})
export class ReportsModule {}
