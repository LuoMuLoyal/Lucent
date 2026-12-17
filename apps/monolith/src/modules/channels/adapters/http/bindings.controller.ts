import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
import { unwrapResult } from '../../../../common/result/index.js';
import { ChannelBindings } from '../../application/use_cases/bindings.js';
import type { ChannelBindingState } from '../../domain/binding.js';
import {
  channelBindingListSchema,
  channelPairingResponseSchema,
  createChannelPairingSchema,
  deletedBindingSchema,
  type CreateChannelPairingDto,
} from './dto.js';

@ApiTags('Channels')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('channels')
export class ChannelBindingsController {
  constructor(private readonly bindings: ChannelBindings) {}

  @Get('bindings')
  @ApiOperation({
    operationId: 'listChannelBindings',
    summary: 'List IM channel bindings for the authenticated user',
  })
  @SerializeOptions({ schema: channelBindingListSchema })
  async list(@CurrentUser() user: UserPayload) {
    const items = await unwrapResult(this.bindings.listForUser(user.sub));
    return { items: items.map(toWire) };
  }

  @Delete('bindings/:bindingId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'deleteChannelBinding',
    summary: 'Remove one IM channel binding',
  })
  @ApiParam({ name: 'bindingId', description: 'Binding id' })
  @SerializeOptions({ schema: deletedBindingSchema })
  async remove(
    @CurrentUser() user: UserPayload,
    @Param('bindingId') bindingId: string,
  ) {
    return unwrapResult(this.bindings.deleteForUser(user.sub, bindingId));
  }

  @Post('pairing-codes')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'createChannelPairingCode',
    summary: 'Create a short-lived IM pairing code',
  })
  @SerializeOptions({ schema: channelPairingResponseSchema })
  async createPairing(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createChannelPairingSchema }) body: CreateChannelPairingDto,
  ) {
    return unwrapResult(
      this.bindings.createPairingCode(user.sub, body.channel ?? ''),
    );
  }
}

function toWire(row: ChannelBindingState) {
  return {
    id: row.id,
    channel: row.channel,
    platformUserId: row.platformUserId,
    platformConversationId: row.platformConversationId,
    conversationId: row.conversationId,
    enabled: row.enabled,
    updatedAt: row.updatedAt.toISOString(),
  };
}

registerResponseSchema({
  path: '/api/v1/channels/bindings',
  method: 'get',
  componentName: 'ChannelBindingListResponse',
  schema: channelBindingListSchema,
});

registerResponseSchema({
  path: '/api/v1/channels/pairing-codes',
  method: 'post',
  componentName: 'ChannelPairingResponse',
  schema: channelPairingResponseSchema,
});
