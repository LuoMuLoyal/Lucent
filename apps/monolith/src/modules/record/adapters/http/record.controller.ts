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
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { ProblemDetailsDto } from '../../../../common/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { createDailyRecordSchema } from './dto/create-record.js';
import type { CreateDailyRecordDto } from './dto/create-record.js';

import { updateDailyRecordSchema } from './dto/update-record.js';
import type { UpdateDailyRecordDto } from './dto/update-record.js';

import {
  dailyRecordListResponseSchema,
  dailyRecordResponseSchema,
  dailyRecordSummaryResponseSchema,
} from './dto/record-response.js';

import {
  createDailyRecordImageUploadSchema,
  dailyRecordImageUploadResponseSchema,
} from './dto/candidates/record-image-upload.js';
import type { CreateDailyRecordImageUploadDto } from './dto/candidates/record-image-upload.js';

import { dailyRecordCandidateResponseSchema } from './dto/candidates/record-candidate-response.js';

import { generateDailyRecordCandidatesSchema } from './dto/candidates/generate-record-candidates.js';
import type { GenerateDailyRecordCandidatesDto } from './dto/candidates/generate-record-candidates.js';

import { queryDailyRecordSchema } from './dto/query-record.js';
import type { QueryDailyRecordDto } from './dto/query-record.js';
import { queryDailyRecordTrendsSchema } from './dto/query-record-trends.js';
import type { QueryDailyRecordTrendsDto } from './dto/query-record-trends.js';
import { dailyRecordTrendsResponseSchema } from './dto/record-trends.js';
import { DailyRecordCandidatesService } from '../../application/use_cases/generate-candidates.js';
import { DailyRecordImageUploadService } from './image-upload.service.js';
import { RecordsService } from '../../application/services/records-facade.service.js';
import { I18nLang } from 'nestjs-i18n';
import { symptomCatalogResponseSchema } from './dto/symptom-catalog.js';
import type { SymptomCatalogResponseDto } from './dto/symptom-catalog.js';
import { SymptomCatalogService } from './symptom-catalog.service.js';

@ApiTags('Daily Records')
@ApiBearerAuth('access-token')
@Controller('record')
export class RecordController {
  constructor(
    private readonly recordsService: RecordsService,
    private readonly dailyRecordCandidatesService: DailyRecordCandidatesService,
    private readonly imageUploadService: DailyRecordImageUploadService,
    private readonly symptomCatalogService: SymptomCatalogService,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listDailyRecords',
    summary: 'List daily records for a given date',
  })
  @ApiResponse({
    status: 200,
    description: 'Daily records for the date.',
  })
  @SerializeOptions({ schema: dailyRecordListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryDailyRecordSchema })
    query: QueryDailyRecordDto,
  ) {
    const result = await this.recordsService.list(
      user.sub,
      query.date,
      query.kind,
      query.page ?? 1,
      query.pageSize ?? 50,
    );
    return result;
  }

  @Get('summary')
  @ApiOperation({
    operationId: 'summary',
    summary: 'Get daily record summary (counts by kind)',
  })
  @ApiQuery({ name: 'date', required: true, example: '2026-06-04' })
  @ApiResponse({
    status: 200,
    description: 'Daily record counts grouped by kind for the date.',
  })
  @SerializeOptions({ schema: dailyRecordSummaryResponseSchema })
  async summary(@CurrentUser() user: UserPayload, @Query('date') date: string) {
    const result = await this.recordsService.summary(user.sub, date);
    return result;
  }

  @Get('trends')
  @ApiOperation({
    operationId: 'getDailyRecordTrends',
    summary:
      'Get daily record trend aggregates for a trailing week/month window',
  })
  @ApiResponse({
    status: 200,
    description:
      'Per-kind daily points, coverage, current/previous-window means and delta.',
  })
  @SerializeOptions({ schema: dailyRecordTrendsResponseSchema })
  async trends(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryDailyRecordTrendsSchema })
    query: QueryDailyRecordTrendsDto,
  ) {
    return this.recordsService.trends(user.sub, query.date, query.period);
  }

  @Get('symptom-catalog')
  @ApiOperation({
    operationId: 'getSymptomCatalog',
    summary: 'List the symptom catalog (codes + labels)',
  })
  @ApiResponse({
    status: 200,
    description:
      'Static symptom catalog: stable codes in display order, labels localized via Accept-Language.',
  })
  @SerializeOptions({ schema: symptomCatalogResponseSchema })
  symptomCatalog(): SymptomCatalogResponseDto {
    return this.symptomCatalogService.list();
  }

  @Post('attachments/images/presign-upload')
  @ApiOperation({
    operationId: 'createImageUpload',
    summary: 'Create a signed URL for daily record image upload',
  })
  @ApiResponse({
    status: 201,
    description: 'Presigned upload metadata for direct object storage upload.',
  })
  @SerializeOptions({ schema: dailyRecordImageUploadResponseSchema })
  async createImageUpload(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createDailyRecordImageUploadSchema })
    dto: CreateDailyRecordImageUploadDto,
  ) {
    const result = await this.imageUploadService.createPresignedUpload(
      user.sub,
      dto,
    );
    return result;
  }

  @Post('candidate-records/generate')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'generateCandidates',
    summary: 'Generate AI candidate daily records from a natural-language note',
  })
  @ApiResponse({
    status: 200,
    description: 'Generated candidate daily records (not saved yet).',
  })
  @SerializeOptions({ schema: dailyRecordCandidateResponseSchema })
  async generateCandidates(
    @CurrentUser() user: UserPayload,
    @Body({ schema: generateDailyRecordCandidatesSchema })
    dto: GenerateDailyRecordCandidatesDto,
    @I18nLang() language: string,
  ) {
    const result = await this.dailyRecordCandidatesService.generate(
      user.sub,
      dto,
      language,
    );
    return result;
  }

  @Get(':id')
  @ApiOperation({
    operationId: 'getDailyRecord',
    summary: 'Get a daily record by id',
  })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The daily record.' })
  @SerializeOptions({ schema: dailyRecordResponseSchema })
  @ApiResponse({
    status: 403,
    description: 'Daily record is owned by another user',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Daily record not found',
    type: ProblemDetailsDto,
  })
  async get(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.recordsService.get(user.sub, id));
  }

  @Post()
  @ApiOperation({
    operationId: 'createDailyRecord',
    summary: 'Create a daily record',
  })
  @ApiResponse({ status: 201, description: 'The created daily record.' })
  @SerializeOptions({ schema: dailyRecordResponseSchema })
  @ApiResponse({
    status: 400,
    description: 'Invalid record payload, or linked health event is not active',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 403,
    description: 'Linked health event is owned by another user',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Linked health event not found',
    type: ProblemDetailsDto,
  })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createDailyRecordSchema })
    dto: CreateDailyRecordDto,
  ) {
    return unwrapResult(this.recordsService.create(user.sub, dto));
  }

  @Patch(':id')
  @ApiOperation({
    operationId: 'updateDailyRecord',
    summary: 'Update a daily record',
  })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The updated daily record.' })
  @SerializeOptions({ schema: dailyRecordResponseSchema })
  @ApiResponse({
    status: 400,
    description: 'Invalid record payload, or linked health event is not active',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 403,
    description: 'Daily record or linked health event is owned by another user',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Daily record or linked health event not found',
    type: ProblemDetailsDto,
  })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: updateDailyRecordSchema })
    dto: UpdateDailyRecordDto,
  ) {
    return unwrapResult(this.recordsService.update(user.sub, id, dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'deleteDailyRecord',
    summary: 'Soft-delete a daily record',
  })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 204, description: 'Daily record deleted.' })
  @ApiResponse({
    status: 403,
    description: 'Daily record is owned by another user',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Daily record not found',
    type: ProblemDetailsDto,
  })
  async delete(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    await unwrapResult(this.recordsService.delete(user.sub, id));
    return;
  }
}

// 201 主成功响应注记:export-openapi 目前只把注册组件的 200 响应回写为
// $ref;以下 201 端点(POST create / POST presign-upload)的响应体同样按稳定
// 组件名登记,导出脚本支持 201 回写后自动生效。路径与导出的 OpenAPI 路径
// 一致(模块挂在 RouterModule `user` 前缀下,路径参数用 `{…}` 花括号形式)。
registerResponseSchema({
  path: '/api/v1/user/record',
  method: 'get',
  componentName: 'DailyRecordListResponse',
  schema: dailyRecordListResponseSchema,
  description: 'Daily records for the date.',
});

registerResponseSchema({
  path: '/api/v1/user/record/summary',
  method: 'get',
  componentName: 'DailyRecordSummaryResponse',
  schema: dailyRecordSummaryResponseSchema,
  description: 'Daily record counts grouped by kind for the date.',
});

registerResponseSchema({
  path: '/api/v1/user/record/trends',
  method: 'get',
  componentName: 'DailyRecordTrendsResponse',
  schema: dailyRecordTrendsResponseSchema,
  description:
    'Per-kind daily points, coverage, current/previous-window means and delta.',
});

registerResponseSchema({
  path: '/api/v1/user/record/symptom-catalog',
  method: 'get',
  componentName: 'SymptomCatalogResponse',
  schema: symptomCatalogResponseSchema,
  description:
    'Static symptom catalog: stable codes in display order, labels localized via Accept-Language.',
});

registerResponseSchema({
  path: '/api/v1/user/record/attachments/images/presign-upload',
  method: 'post',
  componentName: 'DailyRecordImageUploadResponse',
  schema: dailyRecordImageUploadResponseSchema,
  description: 'Presigned upload metadata for direct object storage upload.',
});

registerResponseSchema({
  path: '/api/v1/user/record/candidate-records/generate',
  method: 'post',
  componentName: 'DailyRecordCandidateResponse',
  schema: dailyRecordCandidateResponseSchema,
  description: 'Generated candidate daily records (not saved yet).',
});

registerResponseSchema({
  path: '/api/v1/user/record/{id}',
  method: 'get',
  componentName: 'DailyRecordResponse',
  schema: dailyRecordResponseSchema,
  description: 'The daily record.',
});

registerResponseSchema({
  path: '/api/v1/user/record',
  method: 'post',
  componentName: 'DailyRecordResponse',
  schema: dailyRecordResponseSchema,
  description: 'The created daily record.',
});

registerResponseSchema({
  path: '/api/v1/user/record/{id}',
  method: 'patch',
  componentName: 'DailyRecordResponse',
  schema: dailyRecordResponseSchema,
  description: 'The updated daily record.',
});
