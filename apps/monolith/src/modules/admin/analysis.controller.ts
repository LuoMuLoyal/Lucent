import {
  Body,
  Controller,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import {
  ProblemDetailsDto,
  registerResponseSchema,
} from '../../common/index.js';
import { CurrentUser } from '../auth/index.js';
import type { UserPayload } from '../auth/index.js';
import { AdminGuard } from './guards/admin.guard.js';
import { AdminPermissionGuard } from './guards/admin-permission.guard.js';
import { RequirePermission } from './decorators/require-permission.decorator.js';
import { AdminAnalysisService } from './infrastructure/console/analysis.service.js';
import { generateTodayAnalysisSchema } from '../analysis/adapters/http/dto/generate-analysis.js';
import type { GenerateTodayAnalysisDto } from '../analysis/adapters/http/dto/generate-analysis.js';
import {
  analysisDataSchema,
  analysisReadDataSchema,
  analysisRefreshPendingDataSchema,
  analysisRefreshReadyDataSchema,
} from '../analysis/adapters/http/dto/analysis-response.js';

const adminUserIdParamSchema = z.uuid();

/**
 * Admin-owned manual Today-analysis refresh for one user.
 *
 * The analysis engine itself has no admin concept, so this controller is the
 * narrow `ops:write` surface on top of its owner service. Generation remains
 * subject to the same per-date budget, cooldown and materialization guards as
 * a user-initiated refresh.
 */
@ApiTags('Admin')
@ApiBearerAuth('access-token')
@Controller('admin/analysis')
@UseGuards(AdminGuard)
export class AdminAnalysisController {
  constructor(private readonly analysis: AdminAnalysisService) {}

  @Post(':userId/refresh')
  @UseGuards(AdminPermissionGuard)
  @RequirePermission('ops:write')
  @ApiOperation({
    operationId: 'refreshAdminUserAnalysis',
    summary: 'Request a manual Today-analysis refresh for one user',
  })
  @ApiResponse({
    status: 201,
    description: 'Generated analysis, current read state, or a pending job.',
  })
  @ApiResponse({
    status: 404,
    description: 'User not found.',
    type: ProblemDetailsDto,
  })
  async refresh(
    @CurrentUser() actor: UserPayload,
    @Param('userId', { schema: adminUserIdParamSchema }) userId: string,
    @Body({ schema: generateTodayAnalysisSchema })
    body: GenerateTodayAnalysisDto,
  ) {
    const result = await this.analysis.refresh(actor.sub, userId, body);
    if (result == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'User not found',
      });
    }
    return result;
  }
}

const REFRESH_PATH = '/api/v1/admin/analysis/{userId}/refresh';

registerResponseSchema({
  path: REFRESH_PATH,
  method: 'post',
  componentName: 'AdminAnalysisRefreshData',
  schema: analysisDataSchema,
  description: 'A freshly generated Today AI analysis resource.',
});

registerResponseSchema({
  path: REFRESH_PATH,
  method: 'post',
  componentName: 'AdminAnalysisRefreshReadData',
  schema: analysisReadDataSchema,
  description: 'The persisted analysis read state.',
});

registerResponseSchema({
  path: REFRESH_PATH,
  method: 'post',
  componentName: 'AdminAnalysisRefreshPendingData',
  schema: analysisRefreshPendingDataSchema,
  description: 'The enqueued refresh outcome.',
});

registerResponseSchema({
  path: REFRESH_PATH,
  method: 'post',
  componentName: 'AdminAnalysisRefreshReadyData',
  schema: analysisRefreshReadyDataSchema,
  description: 'The synchronous refresh outcome.',
});
