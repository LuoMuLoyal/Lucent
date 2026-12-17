import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser, JwtAuthGuard } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { ChannelSend } from '../../application/use_cases/send.js';
import {
  sendChannelMessageResponseSchema,
  sendChannelMessageSchema,
  type SendChannelMessageDto,
} from './dto.js';

@ApiTags('Channels')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('channels/messages')
export class ChannelMessagesController {
  constructor(private readonly send: ChannelSend) {}

  @Post('send')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'sendChannelMessage',
    summary: 'Send an outbound IM message via the channel sidecar',
  })
  @SerializeOptions({ schema: sendChannelMessageResponseSchema })
  async sendMessage(
    @CurrentUser() user: UserPayload,
    @Body({ schema: sendChannelMessageSchema }) body: SendChannelMessageDto,
  ) {
    return unwrapResult(
      this.send.send({
        userId: user.sub,
        channel: body.channel,
        bindingId: body.bindingId,
        text: body.text,
      }),
    );
  }
}

registerResponseSchema({
  path: '/api/v1/channels/messages/send',
  method: 'post',
  componentName: 'SendChannelMessageResponse',
  schema: sendChannelMessageResponseSchema,
});
