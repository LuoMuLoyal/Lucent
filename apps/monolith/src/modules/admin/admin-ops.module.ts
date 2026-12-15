import { Module } from '@nestjs/common';
import { AdminModule } from './admin.module.js';
import { AnalysisModule } from '../analysis/analysis.module.js';
import { AdminAnalysisController } from './analysis.controller.js';
import { AdminAnalysisService } from './infrastructure/console/analysis.service.js';

/**
 * Admin-owned manual analysis refresh surface.
 *
 * `AnalysisModule` is loaded independently of `AdminModule`; keeping this
 * controller in its own module avoids making `AdminModule` depend on the
 * analysis graph (which already imports notifications, assistant, record and
 * reminder modules). `AdminModule` remains the only source of guards.
 */
@Module({
  imports: [AdminModule, AnalysisModule],
  controllers: [AdminAnalysisController],
  providers: [AdminAnalysisService],
})
export class AdminOpsModule {}
