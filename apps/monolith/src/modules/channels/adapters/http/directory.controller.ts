import { Controller, Get, SerializeOptions, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { ListChannelDirectory } from '../../application/use_cases/list-directory.js';
import { channelDirectoryResponseSchema } from './dto.js';

@ApiTags('Channels')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('channels')
export class ChannelDirectoryController {
  constructor(private readonly listDirectory: ListChannelDirectory) {}

  @Get('directory')
  @ApiOperation({
    operationId: 'listChannelDirectory',
    summary: 'List official IM channels (QwenPaw catalog)',
  })
  @SerializeOptions({ schema: channelDirectoryResponseSchema })
  directory() {
    return this.listDirectory.execute();
  }
}

registerResponseSchema({
  path: '/api/v1/channels/directory',
  method: 'get',
  componentName: 'ChannelDirectoryResponse',
  schema: channelDirectoryResponseSchema,
});
