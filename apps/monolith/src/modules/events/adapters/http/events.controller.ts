import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { EventKind } from '../../../../common/contracts/prisma.js';
import { ProblemDetailsDto, formatDateOnly } from '../../../../common/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { createEventSchema } from './dto/create-event.js';
import type { CreateEventDto } from './dto/create-event.js';
import { endEventSchema } from './dto/end-event.js';
import type { EndEventDto } from './dto/end-event.js';
import {
  eventDateSchema,
  eventListQuerySchema,
} from './dto/event-list-query.js';
import type { EventListQueryDto } from './dto/event-list-query.js';
import {
  eventListResponseSchema,
  eventNullableResponseSchema,
  eventResponseSchema,
} from './dto/event-response.js';
import type { EventItemDto } from './dto/event-response.js';
import { upsertEventCheckInSchema } from './dto/upsert-check-in.js';
import type { UpsertEventCheckInDto } from './dto/upsert-check-in.js';
import type {
  EventCheckInRecord,
  EventCoverageRecord,
  EventRecord,
  EventView,
} from '../../application/ports/events.js';
import { CheckInsService } from '../../application/use_cases/check-ins.js';
import { EventsService } from '../../application/use_cases/events.js';

/** Path id of a health event (format is validated downstream by the DB uuid). */
const eventIdSchema = z.string().min(1).describe('Health event id.');

@ApiTags('Events')
@ApiBearerAuth('access-token')
@Controller('events')
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
    private readonly checkInsService: CheckInsService,
  ) {}

  @Post()
  @ApiOperation({
    operationId: 'createEvent',
    summary: 'Start a user-confirmed health event',
  })
  @ApiResponse({ status: 201, description: 'The created health event.' })
  @SerializeOptions({ schema: eventResponseSchema })
  @ApiResponse({
    status: 404,
    description: 'Related medicine or reason record not found',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 409,
    description: 'An active health event already exists',
    type: ProblemDetailsDto,
  })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createEventSchema })
    dto: CreateEventDto,
  ) {
    const event = await unwrapResult(this.eventsService.create(user.sub, dto));
    return this.toItem(event);
  }

  @Get('active')
  @ApiOperation({
    operationId: 'active',
    summary: 'Get the current active health event',
  })
  @ApiResponse({
    status: 200,
    description: 'The active health event, or null when none is active.',
  })
  @SerializeOptions({ schema: eventNullableResponseSchema })
  async active(
    @CurrentUser() user: UserPayload,
    @Query({ schema: eventListQuerySchema })
    query: EventListQueryDto = {},
  ) {
    const event = await this.eventsService.findActiveView(user.sub, query.date);
    return event == null ? null : this.toItem(event);
  }

  @Get()
  @ApiOperation({
    operationId: 'listEvents',
    summary: 'List the user health event history',
  })
  @ApiResponse({
    status: 200,
    description: 'The user health event history page.',
  })
  @SerializeOptions({ schema: eventListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: eventListQuerySchema })
    query: EventListQueryDto = {},
  ) {
    const result = await this.eventsService.listViews(user.sub, query.date);
    return {
      items: result.items.map((event) => this.toItem(event)),
      total: result.total,
    };
  }

  @Get(':id')
  @ApiOperation({
    operationId: 'getEvent',
    summary: 'Get one user health event',
  })
  @ApiResponse({ status: 200, description: 'The health event.' })
  @SerializeOptions({ schema: eventResponseSchema })
  @ApiResponse({
    status: 403,
    description: 'Health event is owned by another user',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Health event not found',
    type: ProblemDetailsDto,
  })
  async get(
    @CurrentUser() user: UserPayload,
    @Param('id', { schema: eventIdSchema }) id: string,
    @Query({ schema: eventListQuerySchema })
    query: EventListQueryDto = {},
  ) {
    const event = await unwrapResult(
      this.eventsService.findByIdView(user.sub, id, query.date),
    );
    return this.toItem(event);
  }

  @Put(':id/check-ins/:date')
  @ApiOperation({
    operationId: 'upsertCheckIn',
    summary: 'Upsert a user-confirmed daily event check-in',
  })
  @ApiResponse({ status: 200, description: 'The updated health event.' })
  @SerializeOptions({ schema: eventResponseSchema })
  @ApiResponse({
    status: 400,
    description: 'Invalid outcome or date, or event is not active',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 403,
    description: 'Health event is owned by another user',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Health event not found',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Duplicate check-in for the same event and date (race)',
    type: ProblemDetailsDto,
  })
  async upsertCheckIn(
    @CurrentUser() user: UserPayload,
    @Param('id', { schema: eventIdSchema }) id: string,
    @Param('date', { schema: eventDateSchema }) date: string,
    @Body({ schema: upsertEventCheckInSchema })
    dto: UpsertEventCheckInDto,
  ) {
    await unwrapResult(
      this.checkInsService.upsertForDate(user.sub, id, date, dto),
    );
    const event = await unwrapResult(
      this.eventsService.findByIdView(user.sub, id, date),
    );
    return this.toItem(event);
  }

  @Post(':id/end')
  @ApiOperation({
    operationId: 'end',
    summary: 'End a health event with an explicit outcome',
  })
  @ApiResponse({ status: 200, description: 'The ended health event.' })
  @SerializeOptions({ schema: eventResponseSchema })
  @ApiResponse({
    status: 400,
    description: 'Invalid outcome or event already ended',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 403,
    description: 'Health event is owned by another user',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Health event not found',
    type: ProblemDetailsDto,
  })
  async end(
    @CurrentUser() user: UserPayload,
    @Param('id', { schema: eventIdSchema }) id: string,
    @Body({ schema: endEventSchema }) dto: EndEventDto,
  ) {
    await unwrapResult(this.eventsService.end(user.sub, id, dto));
    const event = await unwrapResult(
      this.eventsService.findByIdView(user.sub, id),
    );
    return this.toItem(event);
  }

  private toItem(event: EventRecord | EventView): EventItemDto {
    const view = 'checkIn' in event ? event : this.withEmptyView(event);
    return {
      id: view.id,
      kind: view.kind ?? EventKind.symptom,
      title: view.title,
      status: view.status,
      startedAt: this.toIso(view.startedAt),
      endedAt: view.endedAt == null ? null : this.toIso(view.endedAt),
      outcome: view.outcome,
      reasonRecordId: view.reasonRecordId,
      currentMedicineIds: [...view.currentMedicineIds],
      checkIn: view.checkIn == null ? null : this.toCheckIn(view.checkIn),
      coverage: this.toCoverage(view.coverage),
    };
  }

  private withEmptyView(event: EventRecord): EventView {
    return {
      ...event,
      checkIn: null,
      coverage: {
        checkInCount: 0,
        firstCheckInDate: null,
        lastCheckInDate: null,
      },
    };
  }

  private toCheckIn(checkIn: EventCheckInRecord) {
    return {
      id: checkIn.id,
      eventId: checkIn.eventId,
      date: this.toDateOnly(checkIn.date),
      outcome: checkIn.outcome,
      createdAt: this.toIso(checkIn.createdAt),
      updatedAt: this.toIso(checkIn.updatedAt),
    };
  }

  private toCoverage(coverage: EventCoverageRecord) {
    return {
      checkInCount: coverage.checkInCount,
      firstCheckInDate: this.toDateOnly(coverage.firstCheckInDate),
      lastCheckInDate: this.toDateOnly(coverage.lastCheckInDate),
    };
  }

  private toIso(value: Date | string): string;
  private toIso(value: Date | string | null | undefined): string | null;
  private toIso(value: Date | string | null | undefined): string | null {
    return value == null
      ? null
      : typeof value === 'string'
        ? value
        : value.toISOString();
  }

  private toDateOnly(value: Date | string): string;
  private toDateOnly(value: Date | string | null): string | null;
  private toDateOnly(value: Date | string | null): string | null {
    return value == null
      ? null
      : typeof value === 'string'
        ? value
        : formatDateOnly(value);
  }
}

// 201 主成功响应注记:export-openapi 目前只把注册组件的 200 响应回写为
// $ref;POST /events 的 201 响应体同样按稳定组件名登记,导出脚本
// 支持 201 回写后自动生效。路径与导出的 OpenAPI 路径一致(模块挂在
// RouterModule `user` 前缀下,路径参数用 `{…}` 花括号形式)。
registerResponseSchema({
  path: '/api/v1/user/events',
  method: 'post',
  componentName: 'EventResponse',
  schema: eventResponseSchema,
  description: 'The created health event.',
});

registerResponseSchema({
  path: '/api/v1/user/events/active',
  method: 'get',
  componentName: 'EventNullableResponse',
  schema: eventNullableResponseSchema,
  description: 'The active health event, or null when none is active.',
});

registerResponseSchema({
  path: '/api/v1/user/events',
  method: 'get',
  componentName: 'EventListResponse',
  schema: eventListResponseSchema,
  description: 'The user health event history page.',
});

registerResponseSchema({
  path: '/api/v1/user/events/{id}',
  method: 'get',
  componentName: 'EventResponse',
  schema: eventResponseSchema,
  description: 'The health event.',
});

registerResponseSchema({
  path: '/api/v1/user/events/{id}/check-ins/{date}',
  method: 'put',
  componentName: 'EventResponse',
  schema: eventResponseSchema,
  description: 'The updated health event.',
});

registerResponseSchema({
  path: '/api/v1/user/events/{id}/end',
  method: 'post',
  componentName: 'EventResponse',
  schema: eventResponseSchema,
  description: 'The ended health event.',
});
