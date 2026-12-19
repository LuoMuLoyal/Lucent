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
import { CreateLab } from '../../application/use_cases/create-lab.js';
import { DeleteLab } from '../../application/use_cases/delete-lab.js';
import { GetLab } from '../../application/use_cases/get-lab.js';
import { ListLabTrends } from '../../application/use_cases/list-lab-trends.js';
import { ListLabs } from '../../application/use_cases/list-labs.js';
import { UpdateLab } from '../../application/use_cases/update-lab.js';
import {
  createLabSchema,
  labListResponseSchema,
  labReportSchema,
  labTrendResponseSchema,
  queryLabTrendsSchema,
  queryLabsSchema,
  updateLabSchema,
} from './dto/lab.js';
import type {
  CreateLabDto,
  QueryLabTrendsDto,
  QueryLabsDto,
  UpdateLabDto,
} from './dto/lab.js';

@ApiTags('Labs')
@ApiBearerAuth('access-token')
@Controller('labs')
export class LabController {
  constructor(
    private readonly listLabs: ListLabs,
    private readonly getLab: GetLab,
    private readonly createLab: CreateLab,
    private readonly updateLab: UpdateLab,
    private readonly deleteLab: DeleteLab,
    private readonly listTrends: ListLabTrends,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listLabs', summary: 'List lab reports' })
  @ApiResponse({ status: 200, description: 'The caller lab reports.' })
  @SerializeOptions({ schema: labListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryLabsSchema }) query: QueryLabsDto,
  ) {
    return unwrapResult(
      this.listLabs.execute(user.sub, query.from, query.to, query.limit),
    );
  }

  @Get('trends')
  @ApiOperation({
    operationId: 'listLabTrends',
    summary: 'List biomarker trends across reports',
  })
  @ApiResponse({ status: 200, description: 'Grouped biomarker series.' })
  @SerializeOptions({ schema: labTrendResponseSchema })
  async trends(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryLabTrendsSchema }) query: QueryLabTrendsDto,
  ) {
    return unwrapResult(
      this.listTrends.execute(
        user.sub,
        query.from,
        query.to,
        query.name,
        query.limit,
      ),
    );
  }

  @Post()
  @ApiOperation({ operationId: 'createLab', summary: 'Create a lab report' })
  @ApiResponse({ status: 201, description: 'The created lab report.' })
  @SerializeOptions({ schema: labReportSchema })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createLabSchema }) dto: CreateLabDto,
  ) {
    return unwrapResult(this.createLab.execute(user.sub, dto));
  }

  @Get(':id')
  @ApiOperation({ operationId: 'getLab', summary: 'Get a lab report' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The lab report with results.' })
  @ApiResponse({
    status: 404,
    description: 'Report not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: labReportSchema })
  async get(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.getLab.execute(user.sub, id));
  }

  @Patch(':id')
  @ApiOperation({
    operationId: 'updateLab',
    summary: 'Update a lab report or replace its results',
  })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The updated lab report.' })
  @ApiResponse({
    status: 404,
    description: 'Report not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: labReportSchema })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: updateLabSchema }) dto: UpdateLabDto,
  ) {
    return unwrapResult(this.updateLab.execute(user.sub, id, dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteLab', summary: 'Delete a lab report' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 204, description: 'Report deleted.' })
  @ApiResponse({
    status: 404,
    description: 'Report not found',
    type: ProblemDetailsDto,
  })
  async delete(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    await unwrapResult(this.deleteLab.execute(user.sub, id));
    return;
  }
}

registerResponseSchema({
  path: '/api/v1/labs',
  method: 'get',
  componentName: 'LabListResponse',
  schema: labListResponseSchema,
  description: 'The caller lab reports.',
});
registerResponseSchema({
  path: '/api/v1/labs/trends',
  method: 'get',
  componentName: 'LabTrendResponse',
  schema: labTrendResponseSchema,
  description: 'Grouped biomarker series.',
});
registerResponseSchema({
  path: '/api/v1/labs',
  method: 'post',
  componentName: 'LabReportResponse',
  schema: labReportSchema,
  description: 'The created lab report.',
});
registerResponseSchema({
  path: '/api/v1/labs/{id}',
  method: 'get',
  componentName: 'LabReportResponse',
  schema: labReportSchema,
  description: 'The lab report with results.',
});
registerResponseSchema({
  path: '/api/v1/labs/{id}',
  method: 'patch',
  componentName: 'LabReportResponse',
  schema: labReportSchema,
  description: 'The updated lab report.',
});
