import { Controller, Get, Query, SerializeOptions } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/index.js';
import { registerResponseSchema } from '../../common/api/response-schema.registry.js';
import { environmentSnapshotQuerySchema } from './dto/snapshot-query.dto.js';
import type { EnvironmentSnapshotQueryDto } from './dto/snapshot-query.dto.js';

import { environmentSnapshotResponseSchema } from './dto/snapshot.dto.js';
import { EnvironmentService } from './services/snapshot.service.js';

@ApiTags('Environment')
@Public()
@Controller('environment')
export class EnvironmentController {
  constructor(private readonly environmentService: EnvironmentService) {}

  @Get('snapshot')
  @ApiOperation({
    operationId: 'getSnapshot',
    summary: 'Get environment snapshot reference or live weather data',
  })
  @ApiResponse({
    status: 200,
    description:
      'Environment snapshot data; dataSource is live when Amap weather succeeded, otherwise static reference data.',
  })
  @SerializeOptions({ schema: environmentSnapshotResponseSchema })
  getSnapshot(
    @Query({ schema: environmentSnapshotQuerySchema })
    query: EnvironmentSnapshotQueryDto,
  ) {
    return this.environmentService.getSnapshot(query);
  }
}

registerResponseSchema({
  path: '/api/v1/environment/snapshot',
  method: 'get',
  componentName: 'EnvironmentSnapshotResponse',
  schema: environmentSnapshotResponseSchema,
  description:
    'Environment snapshot data; dataSource is live when live weather succeeded, otherwise static reference data.',
});
