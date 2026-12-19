import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { ProblemDetailsDto } from '../../../../common/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { CreatePlan } from '../../application/use_cases/create-plan.js';
import { DeletePlan } from '../../application/use_cases/delete-plan.js';
import { GetPlan } from '../../application/use_cases/get-plan.js';
import { ListPlans } from '../../application/use_cases/list-plans.js';
import { UpdatePlan } from '../../application/use_cases/update-plan.js';
import {
  createPlanSchema,
  planListResponseSchema,
  planResponseSchema,
  queryPlansSchema,
  updatePlanSchema,
} from './dto/plan.js';
import type {
  CreatePlanDto,
  QueryPlansDto,
  UpdatePlanDto,
} from './dto/plan.js';

@ApiTags('Plans')
@ApiBearerAuth('access-token')
@Controller('plans')
export class PlanController {
  constructor(
    private readonly listPlans: ListPlans,
    private readonly getPlan: GetPlan,
    private readonly createPlan: CreatePlan,
    private readonly updatePlan: UpdatePlan,
    private readonly deletePlan: DeletePlan,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listPlans', summary: 'List meal plans' })
  @ApiResponse({ status: 200, description: 'The caller meal plans.' })
  @SerializeOptions({ schema: planListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryPlansSchema }) query: QueryPlansDto,
  ) {
    return unwrapResult(
      this.listPlans.execute(user.sub, query.active, query.limit),
    );
  }

  @Post()
  @ApiOperation({ operationId: 'createPlan', summary: 'Create a meal plan' })
  @ApiResponse({ status: 201, description: 'The created meal plan.' })
  @SerializeOptions({ schema: planResponseSchema })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createPlanSchema }) dto: CreatePlanDto,
  ) {
    return unwrapResult(this.createPlan.execute(user.sub, dto));
  }

  @Get(':id')
  @ApiOperation({ operationId: 'getPlan', summary: 'Get a meal plan' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The meal plan.' })
  @ApiResponse({
    status: 404,
    description: 'Plan not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: planResponseSchema })
  async get(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.getPlan.execute(user.sub, id));
  }

  @Patch(':id')
  @ApiOperation({ operationId: 'updatePlan', summary: 'Update a meal plan' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The updated meal plan.' })
  @ApiResponse({
    status: 404,
    description: 'Plan not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: planResponseSchema })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: updatePlanSchema }) dto: UpdatePlanDto,
  ) {
    return unwrapResult(this.updatePlan.execute(user.sub, id, dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deletePlan', summary: 'Delete a meal plan' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 204, description: 'Plan deleted.' })
  @ApiResponse({
    status: 404,
    description: 'Plan not found',
    type: ProblemDetailsDto,
  })
  async delete(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    await unwrapResult(this.deletePlan.execute(user.sub, id));
    return;
  }
}

registerResponseSchema({
  path: '/api/v1/plans',
  method: 'get',
  componentName: 'PlanListResponse',
  schema: planListResponseSchema,
  description: 'The caller meal plans.',
});

registerResponseSchema({
  path: '/api/v1/plans',
  method: 'post',
  componentName: 'PlanResponse',
  schema: planResponseSchema,
  description: 'The created meal plan.',
});

registerResponseSchema({
  path: '/api/v1/plans/{id}',
  method: 'get',
  componentName: 'PlanResponse',
  schema: planResponseSchema,
  description: 'The meal plan.',
});

registerResponseSchema({
  path: '/api/v1/plans/{id}',
  method: 'patch',
  componentName: 'PlanResponse',
  schema: planResponseSchema,
  description: 'The updated meal plan.',
});
