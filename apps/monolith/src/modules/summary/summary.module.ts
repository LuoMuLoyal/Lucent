import { Module } from '@nestjs/common';
import { LlmCommonModule } from '../../common/index.js';
import { LlmRuntimeModule } from '../../llm-runtime/llm-runtime.module.js';
import { AssistantModule } from '../assistant/assistant.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { SummaryController } from './adapters/http/summary.controller.js';
import { ReportSummaryQueueService } from './adapters/queue/summary.js';
import { IReportSummaryReader } from './application/ports/report-summary-reader.js';
import { REPORT_SUMMARY_GENERATOR } from './application/ports/summary.js';
import { ReportsAiSummaryContextService } from './application/read_models/ai-summary/summary-context.js';
import { ReportsLlmSummaryCopyService } from './application/services/summary-copy.js';
import { ReportsAiSummaryService } from './application/use_cases/generate-report-summary.js';
import { ReportsAiSummaryGeneratorService } from './infrastructure/llm/summary-generator.js';

@Module({
  imports: [
    LlmRuntimeModule,
    LlmCommonModule,
    AssistantModule,
    ReportsModule,
    SettingsModule,
  ],
  controllers: [SummaryController],
  providers: [
    ReportsAiSummaryContextService,
    ReportsLlmSummaryCopyService,
    ReportsAiSummaryGeneratorService,
    ReportsAiSummaryService,
    ReportSummaryQueueService,
    {
      provide: REPORT_SUMMARY_GENERATOR,
      useExisting: ReportsAiSummaryGeneratorService,
    },
    { provide: IReportSummaryReader, useExisting: ReportsAiSummaryService },
  ],
  exports: [ReportsAiSummaryService, IReportSummaryReader],
})
export class SummaryModule {}
