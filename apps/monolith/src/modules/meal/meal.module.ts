import { Module } from '@nestjs/common';
import { LlmCommonModule, StorageModule } from '../../common/index.js';
import { LlmRuntimeModule } from '../../llm-runtime/llm-runtime.module.js';
import { PrismaModule } from '../../prisma/index.js';
import { MealController } from './adapters/http/meal.controller.js';
import { MealAnalysisQueue } from './adapters/queue/meal-analysis-queue.js';
import { MealAnalysisSweeper } from './adapters/queue/meal-analysis-sweeper.js';
import { AttachmentUrls } from './application/ports/attachment-urls.js';
import { MealAnalysisJobs } from './application/ports/meal-analysis-jobs.js';
import { MealVisionModel } from './application/ports/meal-vision.js';
import { MealAnalysisPipeline } from './application/services/meal-analysis-pipeline.js';
import { AnalyzeMeal } from './application/use_cases/analyze-meal.js';
import { GetMeal } from './application/use_cases/get-meal.js';
import { MealAnalyses } from './domain/meal/meal-analyses.js';
import { MealAnalysisVisionService } from './infrastructure/llm/meal-vision.js';
import { StorageAttachmentUrls } from './infrastructure/persistence/attachment-urls.js';
import { PrismaMealAnalyses } from './infrastructure/persistence/meal-analyses.js';

@Module({
  imports: [PrismaModule, LlmRuntimeModule, StorageModule, LlmCommonModule],
  controllers: [MealController],
  providers: [
    PrismaMealAnalyses,
    { provide: MealAnalyses, useExisting: PrismaMealAnalyses },
    StorageAttachmentUrls,
    { provide: AttachmentUrls, useExisting: StorageAttachmentUrls },
    MealAnalysisVisionService,
    { provide: MealVisionModel, useExisting: MealAnalysisVisionService },
    MealAnalysisQueue,
    { provide: MealAnalysisJobs, useExisting: MealAnalysisQueue },
    MealAnalysisSweeper,
    MealAnalysisPipeline,
    GetMeal,
    AnalyzeMeal,
  ],
  exports: [MealAnalysisJobs, MealAnalysisSweeper],
})
export class MealModule {}
