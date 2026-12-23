import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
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
import {
  clampPage,
  clampPageSize,
  ProblemDetailsDto,
} from '../../../../common/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { DoseLogService } from '../../application/services/dose-log.js';
import { createDoseLogSchema } from './dto/dose-log.js';
import type { CreateDoseLogDto } from './dto/dose-log.js';
import {
  doseLogListResponseSchema,
  doseLogResponseSchema,
} from './dto/dose-log-response.js';
import {
  doseSlotStatsQuerySchema,
  doseSlotStatsResponseSchema,
} from './dto/dose-slot-stats.js';
import type { DoseSlotStatsQueryDto } from './dto/dose-slot-stats.js';
import { markDoseLogSchema } from './dto/dose-log.js';
import type { MarkDoseLogDto } from './dto/dose-log.js';
import { updateDoseLogSchema } from './dto/dose-log.js';
import type { UpdateDoseLogDto } from './dto/dose-log.js';

@ApiTags('Medicine Dose Logs')
@ApiBearerAuth('access-token')
@Controller('dose')
export class DoseLogController {
  constructor(private readonly doseLogsService: DoseLogService) {}

  @Get('stats')
  @ApiOperation({
    operationId: 'getDoseSlotStats',
    summary: 'Daily due-slot adherence statistics',
  })
  @ApiResponse({
    status: 200,
    description:
      'ObservedMetric-shaped adherence plus explicit slot counts for the date.',
  })
  @SerializeOptions({ schema: doseSlotStatsResponseSchema })
  async stats(
    @CurrentUser() user: UserPayload,
    @Query({ schema: doseSlotStatsQuerySchema }) query: DoseSlotStatsQueryDto,
  ) {
    return await this.doseLogsService.slotStats(user.sub, query.date);
  }

  @Get()
  @ApiOperation({
    operationId: 'listDoseLogs',
    summary: 'List dose logs for a date',
  })
  @ApiQuery({ name: 'date', required: true, example: '2026-06-04' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 50 })
  @ApiResponse({
    status: 200,
    description: 'Dose logs for the requested date.',
  })
  @SerializeOptions({ schema: doseLogListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query('date') date: string,
    @Query('page', new ParseIntPipe({ optional: true })) page: number = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true }))
    pageSize: number = 50,
  ) {
    return await this.doseLogsService.list(
      user.sub,
      date,
      clampPage(page),
      clampPageSize(pageSize),
    );
  }

  @Post()
  @ApiOperation({ operationId: 'createDoseLog', summary: 'Create a dose log' })
  @ApiResponse({ status: 201, description: 'The created dose log.' })
  @SerializeOptions({ schema: doseLogResponseSchema })
  @ApiResponse({
    status: 400,
    description: 'Invalid slot identity (VALIDATION_FAILED)',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Reminder or current medicine not found (RESOURCE_NOT_FOUND)',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Duplicate dose log for the same slot (RESOURCE_CONFLICT): another live row already occupies the slot the request targets.',
    type: ProblemDetailsDto,
  })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createDoseLogSchema }) dto: CreateDoseLogDto,
  ) {
    return await unwrapResult(this.doseLogsService.create(user.sub, dto));
  }

  @Post('mark')
  @ApiOperation({
    operationId: 'mark',
    summary: 'Mark a dose log idempotently for one reminder slot',
  })
  @ApiResponse({
    status: 201,
    description: 'The created or updated dose log for the slot.',
  })
  @SerializeOptions({ schema: doseLogResponseSchema })
  @ApiResponse({
    status: 400,
    description:
      'Missing slot identifier or invalid slot identity (VALIDATION_FAILED)',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Reminder or current medicine not found (RESOURCE_NOT_FOUND)',
    type: ProblemDetailsDto,
  })
  async mark(
    @CurrentUser() user: UserPayload,
    @Body({ schema: markDoseLogSchema }) dto: MarkDoseLogDto,
  ) {
    return await unwrapResult(this.doseLogsService.mark(user.sub, dto));
  }

  @Patch(':id')
  @ApiOperation({ operationId: 'updateDoseLog', summary: 'Update a dose log' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The updated dose log.' })
  @SerializeOptions({ schema: doseLogResponseSchema })
  @ApiResponse({
    status: 404,
    description: 'Dose log not found (RESOURCE_NOT_FOUND)',
    type: ProblemDetailsDto,
  })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: updateDoseLogSchema }) dto: UpdateDoseLogDto,
  ) {
    return await unwrapResult(this.doseLogsService.update(user.sub, id, dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'deleteDoseLog',
    summary: 'Soft-delete a dose log',
  })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 204, description: 'Dose log deleted.' })
  @ApiResponse({
    status: 404,
    description: 'Dose log not found (RESOURCE_NOT_FOUND)',
    type: ProblemDetailsDto,
  })
  async delete(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    await unwrapResult(this.doseLogsService.delete(user.sub, id));
    return;
  }
}

registerResponseSchema({
  path: '/api/v1/user/dose/stats',
  method: 'get',
  componentName: 'DoseSlotStatsResponse',
  schema: doseSlotStatsResponseSchema,
  description: 'Daily due-slot adherence statistics (ObservedMetric contract).',
});

registerResponseSchema({
  path: '/api/v1/user/dose',
  method: 'get',
  componentName: 'DoseLogListResponse',
  schema: doseLogListResponseSchema,
  description: 'Dose logs for the requested date.',
});

registerResponseSchema({
  path: '/api/v1/user/dose',
  method: 'post',
  componentName: 'DoseLogResponse',
  schema: doseLogResponseSchema,
  description: 'The created dose log.',
});

registerResponseSchema({
  path: '/api/v1/user/dose/mark',
  method: 'post',
  componentName: 'DoseLogResponse',
  schema: doseLogResponseSchema,
  description: 'The created or updated dose log for the slot.',
});

registerResponseSchema({
  path: '/api/v1/user/dose/{id}',
  method: 'patch',
  componentName: 'DoseLogResponse',
  schema: doseLogResponseSchema,
  description: 'The updated dose log.',
});
