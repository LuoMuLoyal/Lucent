import { Controller, Get, Param, Post, SerializeOptions } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AnalyzeMeal } from '../../application/use_cases/analyze-meal.js';
import { GetMeal } from '../../application/use_cases/get-meal.js';
import { mealAnalysisResponseSchema } from './dto/meal-response.js';

@ApiTags('Meal')
@ApiBearerAuth('access-token')
@Controller('meal')
export class MealController {
  constructor(
    private readonly getMeal: GetMeal,
    private readonly analyzeMeal: AnalyzeMeal,
  ) {}

  @Get(':recordId')
  @ApiOperation({
    operationId: 'getMealAnalysis',
    summary: 'Get meal analysis for a daily record',
  })
  @ApiParam({ name: 'recordId' })
  @ApiResponse({ status: 200, description: 'Meal analysis resource.' })
  @SerializeOptions({ schema: mealAnalysisResponseSchema })
  async getMealAnalysis(
    @CurrentUser() user: UserPayload,
    @Param('recordId') recordId: string,
  ) {
    return unwrapResult(this.getMeal.execute(user.sub, recordId));
  }

  @Post(':recordId/analyze')
  @ApiOperation({
    operationId: 'analyzeMeal',
    summary: 'Queue meal analysis for a daily record',
  })
  @ApiParam({ name: 'recordId' })
  @ApiResponse({
    status: 201,
    description: 'Meal analysis queued; resource is analyzing.',
  })
  @SerializeOptions({ schema: mealAnalysisResponseSchema })
  async analyzeMealAnalysis(
    @CurrentUser() user: UserPayload,
    @Param('recordId') recordId: string,
  ) {
    return unwrapResult(this.analyzeMeal.execute(user.sub, recordId));
  }
}

registerResponseSchema({
  path: '/api/v1/user/meal/{recordId}',
  method: 'get',
  componentName: 'MealAnalysisResponse',
  schema: mealAnalysisResponseSchema,
  description: 'Meal analysis resource.',
});

registerResponseSchema({
  path: '/api/v1/user/meal/{recordId}/analyze',
  method: 'post',
  componentName: 'MealAnalysisResponse',
  schema: mealAnalysisResponseSchema,
  description: 'Meal analysis queued; resource is analyzing.',
});
