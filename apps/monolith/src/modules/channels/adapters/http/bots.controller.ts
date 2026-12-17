import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser, JwtAuthGuard } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import {
  createDomainFailure,
  errAsync,
  okAsync,
  unwrapResult,
} from '../../../../common/result/index.js';
import { ChannelBots } from '../../application/use_cases/bots.js';
import type { ChannelBotState } from '../../domain/bot.js';
import {
  channelBotListSchema,
  channelBotSchema,
  deletedBotSchema,
  saveChannelBotSchema,
  type SaveChannelBotDto,
} from './dto.js';

@ApiTags('Channels')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('channels/bots')
export class ChannelBotsController {
  constructor(private readonly bots: ChannelBots) {}

  @Get()
  @ApiOperation({
    operationId: 'listChannelBots',
    summary: 'List IM bot credential metadata for the authenticated user',
  })
  @SerializeOptions({ schema: channelBotListSchema })
  async list(@CurrentUser() user: UserPayload) {
    const items = await unwrapResult(this.bots.listForUser(user.sub));
    return { items: items.map(toWire) };
  }

  @Get(':channel')
  @ApiOperation({
    operationId: 'getChannelBot',
    summary: 'Get one IM bot credential metadata',
  })
  @ApiParam({ name: 'channel', description: 'Official channel key' })
  @SerializeOptions({ schema: channelBotSchema })
  async get(
    @CurrentUser() user: UserPayload,
    @Param('channel') channel: string,
  ) {
    return toWire(
      await unwrapResult(
        this.bots.getForUser(user.sub, channel).andThen((row) => {
          if (row == null) {
            return errAsync(
              createDomainFailure({
                kind: 'not_found',
                code: 'RESOURCE_NOT_FOUND',
              }),
            );
          }
          return okAsync(row);
        }),
      ),
    );
  }

  @Put(':channel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'saveChannelBot',
    summary: 'Create or update IM bot credentials for one channel',
  })
  @ApiParam({ name: 'channel', description: 'Official channel key' })
  @SerializeOptions({ schema: channelBotSchema })
  async save(
    @CurrentUser() user: UserPayload,
    @Param('channel') channel: string,
    @Body({ schema: saveChannelBotSchema }) body: SaveChannelBotDto,
  ) {
    return toWire(
      await unwrapResult(
        this.bots.save({
          userId: user.sub,
          channel,
          enabled: body.enabled,
          ...(body.secrets !== undefined ? { secrets: body.secrets } : {}),
          ...(body.clearSecrets !== undefined
            ? { clearSecrets: body.clearSecrets }
            : {}),
          ...(body.config !== undefined ? { config: body.config } : {}),
        }),
      ),
    );
  }

  @Delete(':channel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'deleteChannelBot',
    summary: 'Delete IM bot credentials for one channel',
  })
  @ApiParam({ name: 'channel', description: 'Official channel key' })
  @SerializeOptions({ schema: deletedBotSchema })
  async remove(
    @CurrentUser() user: UserPayload,
    @Param('channel') channel: string,
  ) {
    return unwrapResult(this.bots.deleteForUser(user.sub, channel));
  }
}

function toWire(row: ChannelBotState) {
  return {
    id: row.id,
    channel: row.channel,
    enabled: row.enabled,
    hasSecrets: row.hasSecrets,
    config: row.config,
    updatedAt: row.updatedAt.toISOString(),
  };
}

registerResponseSchema({
  path: '/api/v1/channels/bots',
  method: 'get',
  componentName: 'ChannelBotListResponse',
  schema: channelBotListSchema,
});

registerResponseSchema({
  path: '/api/v1/channels/bots/{channel}',
  method: 'put',
  componentName: 'ChannelBotResponse',
  schema: channelBotSchema,
});
