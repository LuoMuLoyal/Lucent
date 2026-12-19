import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import {
  queryTrailsSchema,
  saveTrailSchema,
  trailListResponseSchema,
  trailResponseSchema,
} from './dto/trail.js';
import type { QueryTrailsDto, SaveTrailDto } from './dto/trail.js';
import { DeleteTrail } from '../../application/use_cases/delete-trail.js';
import { GetTrail } from '../../application/use_cases/get-trail.js';
import { ListTrails } from '../../application/use_cases/list-trails.js';
import { SaveTrail } from '../../application/use_cases/save-trail.js';

@ApiTags('Trails')
@ApiBearerAuth('access-token')
@Controller('trails')
export class TrailController {
  constructor(
    private readonly saveTrail: SaveTrail,
    private readonly getTrail: GetTrail,
    private readonly deleteTrail: DeleteTrail,
    private readonly listTrails: ListTrails,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listTrails',
    summary: 'List activity GPS trails for a date range',
  })
  @ApiResponse({
    status: 200,
    description:
      'Trail summaries for the caller activity records in the date range (no point arrays).',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid date range or limit',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: trailListResponseSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: queryTrailsSchema }) query: QueryTrailsDto,
  ) {
    return unwrapResult(
      this.listTrails.execute(user.sub, query.from, query.to, query.limit),
    );
  }

  @Get(':recordId')
  @ApiOperation({
    operationId: 'getTrail',
    summary: 'Get the GPS trail of an activity record',
  })
  @ApiParam({ name: 'recordId' })
  @ApiResponse({ status: 200, description: 'The activity trail.' })
  @ApiResponse({
    status: 400,
    description: 'Record is not an activity record',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Record or trail not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: trailResponseSchema })
  async get(
    @CurrentUser() user: UserPayload,
    @Param('recordId') recordId: string,
  ) {
    return unwrapResult(this.getTrail.execute(user.sub, recordId));
  }

  @Put(':recordId')
  @ApiOperation({
    operationId: 'saveTrail',
    summary: 'Save or replace the GPS trail of an activity record',
  })
  @ApiParam({ name: 'recordId' })
  @ApiResponse({ status: 200, description: 'The saved activity trail.' })
  @ApiResponse({
    status: 400,
    description: 'Invalid trail points or record is not an activity record',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Record not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: trailResponseSchema })
  async save(
    @CurrentUser() user: UserPayload,
    @Param('recordId') recordId: string,
    @Body({ schema: saveTrailSchema }) dto: SaveTrailDto,
  ) {
    return unwrapResult(
      this.saveTrail.execute(user.sub, recordId, { points: dto.points }),
    );
  }

  @Delete(':recordId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'deleteTrail',
    summary: 'Delete the GPS trail of an activity record',
  })
  @ApiParam({ name: 'recordId' })
  @ApiResponse({
    status: 204,
    description: 'Trail deleted (or already absent).',
  })
  @ApiResponse({
    status: 400,
    description: 'Record is not an activity record',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Record not found',
    type: ProblemDetailsDto,
  })
  async delete(
    @CurrentUser() user: UserPayload,
    @Param('recordId') recordId: string,
  ) {
    await unwrapResult(this.deleteTrail.execute(user.sub, recordId));
    return;
  }
}

registerResponseSchema({
  path: '/api/v1/trails',
  method: 'get',
  componentName: 'TrailListResponse',
  schema: trailListResponseSchema,
  description:
    'Trail summaries for the caller activity records in the date range (no point arrays).',
});

registerResponseSchema({
  path: '/api/v1/trails/{recordId}',
  method: 'get',
  componentName: 'TrailResponse',
  schema: trailResponseSchema,
  description: 'The activity trail.',
});

registerResponseSchema({
  path: '/api/v1/trails/{recordId}',
  method: 'put',
  componentName: 'TrailResponse',
  schema: trailResponseSchema,
  description: 'The saved activity trail.',
});
