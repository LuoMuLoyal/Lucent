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
import { CreateCycle } from '../../application/use_cases/create-cycle.js';
import { DeleteCycle } from '../../application/use_cases/delete-cycle.js';
import { GetCycle } from '../../application/use_cases/get-cycle.js';
import { ListCycle } from '../../application/use_cases/list-cycle.js';
import { UpdateCycle } from '../../application/use_cases/update-cycle.js';
import {
  createCycleSchema,
  cycleListResponseSchema,
  cycleResponseSchema,
  queryCycleSchema,
  updateCycleSchema,
} from './dto/cycle.js';
import type {
  CreateCycleDto,
  QueryCycleDto,
  UpdateCycleDto,
} from './dto/cycle.js';

@ApiTags('Cycle')
@ApiBearerAuth('access-token')
@Controller('cycle')
export class CycleController {
  constructor(
    private readonly listCycle: ListCycle,
    private readonly getCycle: GetCycle,
    private readonly createCycle: CreateCycle,
    private readonly updateCycle: UpdateCycle,
    private readonly deleteCycle: DeleteCycle,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listCycle',
    summary: 'List cycle events in a date range',
  })
  @ApiResponse({ status: 200, description: 'The caller cycle events.' })
  @SerializeOptions({ schema: cycleListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryCycleSchema }) query: QueryCycleDto,
  ) {
    return unwrapResult(
      this.listCycle.execute(user.sub, query.from, query.to, query.limit),
    );
  }

  @Post()
  @ApiOperation({ operationId: 'createCycle', summary: 'Create a cycle event' })
  @ApiResponse({ status: 201, description: 'The created cycle event.' })
  @SerializeOptions({ schema: cycleResponseSchema })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createCycleSchema }) dto: CreateCycleDto,
  ) {
    return unwrapResult(this.createCycle.execute(user.sub, dto));
  }

  @Get(':id')
  @ApiOperation({ operationId: 'getCycle', summary: 'Get a cycle event' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The cycle event.' })
  @ApiResponse({
    status: 404,
    description: 'Cycle event not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: cycleResponseSchema })
  async get(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.getCycle.execute(user.sub, id));
  }

  @Patch(':id')
  @ApiOperation({ operationId: 'updateCycle', summary: 'Update a cycle event' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The updated cycle event.' })
  @ApiResponse({
    status: 404,
    description: 'Cycle event not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: cycleResponseSchema })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: updateCycleSchema }) dto: UpdateCycleDto,
  ) {
    return unwrapResult(this.updateCycle.execute(user.sub, id, dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteCycle', summary: 'Delete a cycle event' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 204, description: 'Cycle event deleted.' })
  @ApiResponse({
    status: 404,
    description: 'Cycle event not found',
    type: ProblemDetailsDto,
  })
  async delete(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    await unwrapResult(this.deleteCycle.execute(user.sub, id));
    return;
  }
}

registerResponseSchema({
  path: '/api/v1/cycle',
  method: 'get',
  componentName: 'CycleListResponse',
  schema: cycleListResponseSchema,
  description: 'The caller cycle events.',
});
registerResponseSchema({
  path: '/api/v1/cycle',
  method: 'post',
  componentName: 'CycleResponse',
  schema: cycleResponseSchema,
  description: 'The created cycle event.',
});
registerResponseSchema({
  path: '/api/v1/cycle/{id}',
  method: 'get',
  componentName: 'CycleResponse',
  schema: cycleResponseSchema,
  description: 'The cycle event.',
});
registerResponseSchema({
  path: '/api/v1/cycle/{id}',
  method: 'patch',
  componentName: 'CycleResponse',
  schema: cycleResponseSchema,
  description: 'The updated cycle event.',
});
