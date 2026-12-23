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
  Put,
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
import { CreateHabit } from '../../application/use_cases/create-habit.js';
import { DeleteHabit } from '../../application/use_cases/delete-habit.js';
import { GetHabit } from '../../application/use_cases/get-habit.js';
import { ListHabits } from '../../application/use_cases/list-habits.js';
import { UpdateHabit } from '../../application/use_cases/update-habit.js';
import {
  DeleteHabitCheckin,
  ListHabitCheckins,
  SaveHabitCheckin,
} from '../../application/use_cases/habit-checkins.js';
import {
  createHabitSchema,
  habitCheckinListResponseSchema,
  habitCheckinResponseSchema,
  habitListResponseSchema,
  habitResponseSchema,
  queryHabitCheckinsSchema,
  queryHabitSchema,
  saveHabitCheckinSchema,
  updateHabitSchema,
} from './dto/habit.js';
import type {
  CreateHabitDto,
  QueryHabitCheckinsDto,
  QueryHabitDto,
  SaveHabitCheckinDto,
  UpdateHabitDto,
} from './dto/habit.js';

@ApiTags('Habit')
@ApiBearerAuth('access-token')
@Controller('habits')
export class HabitController {
  constructor(
    private readonly listHabits: ListHabits,
    private readonly getHabit: GetHabit,
    private readonly createHabit: CreateHabit,
    private readonly updateHabit: UpdateHabit,
    private readonly deleteHabit: DeleteHabit,
    private readonly listCheckins: ListHabitCheckins,
    private readonly saveCheckin: SaveHabitCheckin,
    private readonly deleteCheckin: DeleteHabitCheckin,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listHabits',
    summary: 'List the caller habits',
  })
  @SerializeOptions({ schema: habitListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryHabitSchema }) query: QueryHabitDto,
  ) {
    return unwrapResult(
      this.listHabits.execute(
        user.sub,
        query.active === undefined ? undefined : query.active === 'true',
        query.limit,
      ),
    );
  }

  @Get('checkins')
  @ApiOperation({
    operationId: 'listHabitCheckins',
    summary: 'List habit check-ins in a date range',
  })
  @SerializeOptions({ schema: habitCheckinListResponseSchema })
  async checkins(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryHabitCheckinsSchema }) query: QueryHabitCheckinsDto,
  ) {
    return unwrapResult(
      this.listCheckins.execute(user.sub, query.from, query.to, query.limit),
    );
  }

  @Post()
  @ApiOperation({ operationId: 'createHabit', summary: 'Create a habit' })
  @ApiResponse({ status: 201, description: 'The created habit.' })
  @SerializeOptions({ schema: habitResponseSchema })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createHabitSchema }) dto: CreateHabitDto,
  ) {
    return unwrapResult(this.createHabit.execute(user.sub, dto));
  }

  @Get(':id')
  @ApiOperation({ operationId: 'getHabit', summary: 'Get a habit' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The habit.' })
  @ApiResponse({
    status: 404,
    description: 'Habit not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: habitResponseSchema })
  async get(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.getHabit.execute(user.sub, id));
  }

  @Patch(':id')
  @ApiOperation({ operationId: 'updateHabit', summary: 'Update a habit' })
  @ApiParam({ name: 'id' })
  @ApiResponse({ status: 200, description: 'The updated habit.' })
  @ApiResponse({
    status: 404,
    description: 'Habit not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: habitResponseSchema })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: updateHabitSchema }) dto: UpdateHabitDto,
  ) {
    return unwrapResult(this.updateHabit.execute(user.sub, id, dto));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'deleteHabit', summary: 'Delete a habit' })
  @ApiParam({ name: 'id' })
  async delete(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    await unwrapResult(this.deleteHabit.execute(user.sub, id));
    return;
  }

  @Put(':habitId/checkins/:date')
  @ApiOperation({
    operationId: 'saveHabitCheckin',
    summary: 'Set a habit check-in count for a date',
  })
  @ApiParam({ name: 'habitId' })
  @ApiParam({ name: 'date' })
  @ApiResponse({ status: 200, description: 'The saved habit check-in.' })
  @ApiResponse({
    status: 404,
    description: 'Habit not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: habitCheckinResponseSchema })
  async putCheckin(
    @CurrentUser() user: UserPayload,
    @Param('habitId') habitId: string,
    @Param('date') date: string,
    @Body({ schema: saveHabitCheckinSchema }) dto: SaveHabitCheckinDto,
  ) {
    return unwrapResult(
      this.saveCheckin.execute(user.sub, habitId, date, dto.count),
    );
  }

  @Delete(':habitId/checkins/:date')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'deleteHabitCheckin',
    summary: 'Delete a habit check-in for a date',
  })
  @ApiParam({ name: 'habitId' })
  @ApiParam({ name: 'date' })
  async removeCheckin(
    @CurrentUser() user: UserPayload,
    @Param('habitId') habitId: string,
    @Param('date') date: string,
  ) {
    await unwrapResult(this.deleteCheckin.execute(user.sub, habitId, date));
    return;
  }
}

registerResponseSchema({
  path: '/api/v1/habits',
  method: 'get',
  componentName: 'HabitListResponse',
  schema: habitListResponseSchema,
  description: 'The caller habits.',
});
registerResponseSchema({
  path: '/api/v1/habits',
  method: 'post',
  componentName: 'HabitResponse',
  schema: habitResponseSchema,
  description: 'The created habit.',
});
registerResponseSchema({
  path: '/api/v1/habits/{id}',
  method: 'get',
  componentName: 'HabitResponse',
  schema: habitResponseSchema,
  description: 'The habit.',
});
registerResponseSchema({
  path: '/api/v1/habits/{id}',
  method: 'patch',
  componentName: 'HabitResponse',
  schema: habitResponseSchema,
  description: 'The updated habit.',
});
registerResponseSchema({
  path: '/api/v1/habits/checkins',
  method: 'get',
  componentName: 'HabitCheckinListResponse',
  schema: habitCheckinListResponseSchema,
  description: 'The caller habit check-ins.',
});
registerResponseSchema({
  path: '/api/v1/habits/{habitId}/checkins/{date}',
  method: 'put',
  componentName: 'HabitCheckinResponse',
  schema: habitCheckinResponseSchema,
  description: 'The saved habit check-in.',
});
