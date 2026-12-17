import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Public } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { ChannelBindings } from '../../application/use_cases/bindings.js';
import { ChannelTurn } from '../../application/use_cases/turn.js';
import {
  channelTurnResponseSchema,
  channelTurnSchema,
  resolveChannelResponseSchema,
  resolveChannelSchema,
  type ChannelTurnDto,
  type ResolveChannelDto,
} from './dto.js';
import { ChannelSidecarSecretGuard } from './guards/sidecar-secret.guard.js';

@ApiTags('Channels')
@Public()
@UseGuards(ChannelSidecarSecretGuard)
@Controller('channels/internal')
export class ChannelInternalController {
  constructor(
    private readonly bindings: ChannelBindings,
    private readonly turn: ChannelTurn,
  ) {}

  @Post('resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'resolveChannelBinding',
    summary: 'Sidecar: resolve platform identity to Lucent user',
  })
  @SerializeOptions({ schema: resolveChannelResponseSchema })
  async resolve(
    @Body({ schema: resolveChannelSchema }) body: ResolveChannelDto,
  ) {
    const outcome = await unwrapResult(
      this.bindings.resolve({
        channel: body.channel,
        platformUserId: body.platformUserId,
        platformConversationId: body.platformConversationId ?? null,
        pairingCode: body.pairingCode ?? null,
      }),
    );
    if (!outcome.bound) {
      return { bound: false, reason: outcome.reason };
    }
    return {
      bound: true,
      bindingId: outcome.bindingId,
      userId: outcome.userId,
      conversationId: outcome.conversationId,
      channel: outcome.channel,
      platformUserId: outcome.platformUserId,
    };
  }

  @Post('turn')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'runChannelTurn',
    summary: 'Sidecar: run one assistant turn for a bound user',
  })
  @SerializeOptions({ schema: channelTurnResponseSchema })
  async runTurn(@Body({ schema: channelTurnSchema }) body: ChannelTurnDto) {
    return unwrapResult(
      this.turn.execute({
        userId: body.userId,
        text: body.text,
        conversationId: body.conversationId ?? null,
        bindingId: body.bindingId ?? null,
        platformConversationId: body.platformConversationId ?? null,
        ...(body.language !== undefined ? { language: body.language } : {}),
      }),
    );
  }
}

registerResponseSchema({
  path: '/api/v1/channels/internal/resolve',
  method: 'post',
  componentName: 'ResolveChannelResponse',
  schema: resolveChannelResponseSchema,
});

registerResponseSchema({
  path: '/api/v1/channels/internal/turn',
  method: 'post',
  componentName: 'ChannelTurnResponse',
  schema: channelTurnResponseSchema,
});
