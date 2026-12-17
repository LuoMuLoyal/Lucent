import {
  Controller,
  Get,
  Query,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { ListDirectory } from '../../application/use_cases/list-directory.js';
import {
  listDirectoryQuerySchema,
  type ListDirectoryQueryDto,
} from './dto/list-directory.js';
import { pluginDirectoryResponseSchema } from './dto/response.js';

@ApiTags('Plugins')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('plugins')
export class DirectoryController {
  constructor(private readonly listDirectory: ListDirectory) {}

  @Get('directory')
  @ApiOperation({
    operationId: 'listPluginDirectory',
    summary: 'List official plugins compatible with the calling app version',
  })
  @SerializeOptions({ schema: pluginDirectoryResponseSchema })
  directory(
    @Query({ schema: listDirectoryQuerySchema }) query: ListDirectoryQueryDto,
  ) {
    return this.listDirectory.execute(query.appVersion);
  }
}

registerResponseSchema({
  path: '/api/v1/plugins/directory',
  method: 'get',
  componentName: 'PluginDirectoryResponse',
  schema: pluginDirectoryResponseSchema,
});
