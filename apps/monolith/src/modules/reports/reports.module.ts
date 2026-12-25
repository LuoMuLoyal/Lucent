import { Module } from '@nestjs/common';
import { RecordModule } from '../record/record.module.js';
import { EventsModule } from '../events/events.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { DoseModule } from '../dose/dose.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ContextModule } from '../context/context.module.js';
import { ReminderModule } from '../reminder/reminder.module.js';
import { ProductModule } from '../product/product.module.js';
import { ReportsComputationService } from './application/read_models/dashboard/dashboard-computation.js';
import { ReportsContextService } from './adapters/acl/dashboard-context.js';
import { ReportsPresenterService } from './application/read_models/dashboard/dashboard-presenter.js';
import { ReportsService } from './application/use_cases/get-dashboard.js';
import { RecordInsightFeedbackUseCase } from './application/use_cases/record-insight-feedback.js';
import { ReportInsightFeedbackStore } from './application/ports/insight-feedback.js';
import { PrismaReportInsightFeedbackStore } from './infrastructure/persistence/insight-feedback.js';
import { ReportsCacheInvalidationQueueService } from './adapters/queue/cache-invalidation.js';
import { REPORTS_CACHE_INVALIDATION } from './application/ports/cache-invalidation-events.js';
import { ReportsController } from './adapters/http/controllers/reports.controller.js';
import { REPORT_DASHBOARD_CONTEXT } from './application/ports/dashboard.js';

@Module({
  imports: [
    RecordModule,
    EventsModule,
    SafetyModule,
    DoseModule,
    SettingsModule,
    ContextModule,
    ReminderModule,
    ProductModule,
  ],
  controllers: [ReportsController],
  providers: [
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
    ReportsCacheInvalidationQueueService,
    {
      provide: REPORTS_CACHE_INVALIDATION,
      useExisting: ReportsCacheInvalidationQueueService,
    },
    {
      provide: REPORT_DASHBOARD_CONTEXT,
      useExisting: ReportsContextService,
    },
  ],
  exports: [
    ReportsService,
    ReportsComputationService,
    REPORT_DASHBOARD_CONTEXT,
  ],
})
export class ReportsModule {}
