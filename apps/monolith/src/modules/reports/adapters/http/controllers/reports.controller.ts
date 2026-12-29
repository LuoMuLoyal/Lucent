import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { I18nLang } from 'nestjs-i18n';

import { registerResponseSchema } from '../../../../../common/api/response-schema.registry.js';
import type { UserPayload } from '../../../../../modules/auth/index.js';
import { CurrentUser } from '../../../../../modules/auth/index.js';

import { reportDashboardQuerySchema } from '../../../application/read_models/dashboard/report-dashboard-query.js';
import type { ReportDashboardQueryDto } from '../../../application/read_models/dashboard/report-dashboard-query.js';

import { reportDashboardResponseSchema } from '../../../application/read_models/dashboard/report-dashboard-response.js';

import { ReportsService } from '../../../application/use_cases/get-dashboard.js';
import {
  recordInsightFeedbackSchema,
  reportInsightFeedbackResponseSchema,
  RecordInsightFeedbackUseCase,
  type RecordInsightFeedbackCommand,
} from '../../../application/use_cases/record-insight-feedback.js';

@ApiTags('Reports')
@ApiBearerAuth('access-token')
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly recordInsightFeedback: RecordInsightFeedbackUseCase,
  ) {}

  @Get('dashboard')
  @ApiOperation({
    operationId: 'getDashboard',
    summary: 'Get authenticated user report dashboard',
  })
  @ApiResponse({
    status: 200,
    description: 'Report dashboard with metric/trend/finding/pattern blocks.',
  })
  @SerializeOptions({ schema: reportDashboardResponseSchema })
  async getDashboard(
    @CurrentUser() user: UserPayload,
    @Query({ schema: reportDashboardQuerySchema })
    query: ReportDashboardQueryDto,
    @I18nLang() language: string,
  ) {
    return await this.reportsService.getDashboard(user.sub, query, language);
  }

  @Post('insights/feedback')
  @ApiOperation({
    operationId: 'submitReportInsightFeedback',
    summary: 'Submit feedback for a report finding or pattern',
  })
  @ApiResponse({
    status: 201,
    description: 'Recorded report insight feedback.',
  })
  @SerializeOptions({ schema: reportInsightFeedbackResponseSchema })
  async submitInsightFeedback(
    @CurrentUser() user: UserPayload,
    @Body({ schema: recordInsightFeedbackSchema })
    dto: RecordInsightFeedbackCommand,
  ) {
    return await this.recordInsightFeedback.record(user.sub, dto);
  }
}

registerResponseSchema({
  path: '/api/v1/user/reports/dashboard',
  method: 'get',
  componentName: 'ReportDashboardResponse',
  schema: reportDashboardResponseSchema,
  description: 'Report dashboard with blocks of metrics, trends and patterns.',
});

registerResponseSchema({
  path: '/api/v1/user/reports/insights/feedback',
  method: 'post',
  componentName: 'ReportInsightFeedbackResponse',
  schema: reportInsightFeedbackResponseSchema,
  description: 'Recorded feedback for a report finding or pattern.',
});
