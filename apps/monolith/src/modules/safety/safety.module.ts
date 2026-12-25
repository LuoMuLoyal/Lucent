import { Module } from '@nestjs/common';
import { LlmCommonModule } from '../../common/index.js';
import { LlmRuntimeModule } from '../../llm-runtime/llm-runtime.module.js';
import { MedicinesModule } from '../medicines/medicines.module.js';
import { CheckController } from './adapters/http/check.controller.js';
import { OverviewController } from './adapters/http/overview.controller.js';
import { MedicineRiskRefreshQueueService } from './adapters/queue/risk-refresh.js';
import { MedicineRiskCheckService } from './application/use_cases/check-risk.js';
import { MedicationOverviewService } from './application/use_cases/medication-overview.js';
import { RiskDetectionService } from './application/services/risk-scoring.js';
import { MEDICINE_RISK_REFRESH_QUEUE } from './application/ports/risk-refresh-queue.js';
import { MEDICINE_RISK_RECORDS } from './application/ports/risk-records.js';
import { RISK_ASSESSMENT_STORE } from './application/ports/risk-assessment.js';
import { MEDICINE_RISK_LLM_GENERATOR } from './application/ports/risk-llm.js';
import { MedicineRiskLlmGeneratorService } from './infrastructure/llm/risk-check.js';
import { MedicineRiskRecordsStore } from './infrastructure/persistence/risk-records.js';
import { PrismaRiskAssessmentStore } from './infrastructure/persistence/risk-assessments.js';

@Module({
  imports: [MedicinesModule, LlmRuntimeModule, LlmCommonModule],
  controllers: [CheckController, OverviewController],
  providers: [
    MedicineRiskCheckService,
    MedicationOverviewService,
    RiskDetectionService,
    MedicineRiskRefreshQueueService,
    {
      provide: MEDICINE_RISK_REFRESH_QUEUE,
      useExisting: MedicineRiskRefreshQueueService,
    },
    MedicineRiskLlmGeneratorService,
    MedicineRiskRecordsStore,
    PrismaRiskAssessmentStore,
    { provide: MEDICINE_RISK_RECORDS, useExisting: MedicineRiskRecordsStore },
    {
      provide: RISK_ASSESSMENT_STORE,
      useExisting: PrismaRiskAssessmentStore,
    },
    {
      provide: MEDICINE_RISK_LLM_GENERATOR,
      useExisting: MedicineRiskLlmGeneratorService,
    },
  ],
  exports: [MedicineRiskCheckService],
})
export class SafetyModule {}
