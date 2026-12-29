import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Res,
  SerializeOptions,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { I18nLang } from 'nestjs-i18n';
import { RouteConfig } from '@nestjs/platform-fastify';

import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import {
  endSse,
  openSse,
  SseProblemDetailsMapper,
  writeSseEvent,
  SseConnectionRegistry,
} from '../../../../common/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser } from '../../../auth/index.js';

import { generateReportSummarySchema } from '../../application/use_cases/generate-report-summary-command.js';
import type { GenerateReportSummaryDto } from '../../application/use_cases/generate-report-summary-command.js';
import {
  reportSummaryAsyncResponseSchema,
  reportSummaryResponseSchema,
} from '../../application/read_models/report-summary-response.js';
import { ReportSummaryQueueService } from '../queue/summary.js';
import { ReportsAiSummaryService } from '../../application/use_cases/generate-report-summary.js';

@ApiTags('Summary')
@ApiBearerAuth('access-token')
@Controller('summary')
export class SummaryController {
  private readonly logger = new Logger(SummaryController.name);

  constructor(
    private readonly reportsAiSummaryService: ReportsAiSummaryService,
    private readonly reportSummaryQueueService: ReportSummaryQueueService,
    private readonly sseRegistry: SseConnectionRegistry,
    private readonly sseProblemDetails: SseProblemDetailsMapper,
  ) {}

  @Post('generate')
  @ApiOperation({
    operationId: 'generateSummary',
    summary: 'Generate authenticated user AI summary for report',
  })
  @ApiResponse({
    status: 200,
    description: 'AI report summary resource.',
  })
  @SerializeOptions({ schema: reportSummaryResponseSchema })
  async generateSummary(
    @CurrentUser() user: UserPayload,
    @Body({ schema: generateReportSummarySchema })
    dto: GenerateReportSummaryDto,
    @I18nLang() language: string,
  ) {
    return await this.reportsAiSummaryService.generate(user.sub, dto, language);
  }

  @Post('generate/async')
  @ApiOperation({
    operationId: 'enqueueSummaryGeneration',
    summary: 'Enqueue AI report summary generation (async)',
  })
  @ApiResponse({
    status: 201,
    description:
      'When a queue is configured, accepted with a `jobId` for polling; ' +
      'otherwise the summary is generated synchronously and returned.',
  })
  @SerializeOptions({ schema: reportSummaryAsyncResponseSchema })
  async generateSummaryAsync(
    @CurrentUser() user: UserPayload,
    @Body({ schema: generateReportSummarySchema })
    dto: GenerateReportSummaryDto,
    @I18nLang() language: string,
  ) {
    const jobId = await this.reportSummaryQueueService.enqueue(
      user.sub,
      dto,
      language,
    );
    if (jobId != null) {
      return {
        jobId,
        status: 'queued' as const,
      };
    }

    return {
      data: await this.reportsAiSummaryService.generate(
        user.sub,
        dto,
        language,
      ),
    };
  }

  @SkipThrottle()
  @Get('generate/status/:jobId')
  @ApiOperation({
    operationId: 'generateSummaryStatus',
    summary: 'Poll AI report summary generation status',
  })
  @ApiParam({ name: 'jobId' })
  async generateSummaryStatus(
    @CurrentUser() user: UserPayload,
    @Param('jobId') jobId: string,
  ) {
    const status = await this.reportSummaryQueueService.getStatus(
      jobId,
      user.sub,
    );
    if (status == null) {
      return { status: 'not_found' };
    }
    return status;
  }

  @Post('generate/stream')
  @RouteConfig({ compress: false })
  @ApiOperation({
    operationId: 'generateSummaryStream',
    summary: 'Stream AI report summary generation events (SSE)',
    description:
      'Progress events (`progress`), LLM partials (`chunk`), a final ' +
      '`result` when ready, and an `error` event on failure.',
  })
  @ApiResponse({ status: 200, description: 'SSE stream of summary events.' })
  async generateSummaryStream(
    @CurrentUser() user: UserPayload,
    @Body({ schema: generateReportSummarySchema })
    dto: GenerateReportSummaryDto,
    @I18nLang() language: string,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    openSse(reply, this.sseRegistry, language, user.sub);

    try {
      const result = await this.reportsAiSummaryService.generateStream(
        user.sub,
        dto,
        language,
        (event) => {
          writeSseEvent(reply.raw, {
            event: 'summary',
            data: event,
          });
        },
      );
      writeSseEvent(reply.raw, {
        event: 'result',
        data: result,
      });
    } catch (error: unknown) {
      this.logger.error({ error }, 'Report summary stream failed');
      writeSseEvent(reply.raw, {
        event: 'error',
        data: this.sseProblemDetails.build(error, { lang: language }),
      });
    } finally {
      writeSseEvent(reply.raw, { event: 'done', data: null });
      endSse(reply.raw, this.sseRegistry);
    }
  }
}

registerResponseSchema({
  path: '/api/v1/user/summary/generate',
  method: 'post',
  componentName: 'ReportSummaryResponse',
  schema: reportSummaryResponseSchema,
  description: 'AI report summary resource.',
});

registerResponseSchema({
  path: '/api/v1/user/summary/generate/async',
  method: 'post',
  componentName: 'ReportSummaryAsyncResponseData',
  schema: reportSummaryAsyncResponseSchema,
  description:
    'Async generation accepted (returns a jobId for polling) or returned synchronously.',
});

registerResponseSchema({
  path: '/api/v1/user/summary/generate/stream',
  method: 'post',
  componentName: 'ReportSummaryStreamResponse',
  description: 'SSE stream of summary progress/result events.',
  schema: reportSummaryResponseSchema,
});
