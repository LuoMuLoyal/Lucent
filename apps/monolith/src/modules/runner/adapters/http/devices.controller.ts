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
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser, JwtAuthGuard, Public } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { RunnerRegistry } from '../../application/services/device-registry.js';
import { InvokeForwarder } from '../../application/services/invoke-forwarder.js';
import { RunnerSessions } from '../../application/services/sessions.js';
import {
  deletedSchema,
  invokeRunnerResponseSchema,
  invokeRunnerSchema,
  pairRunnerResponseSchema,
  pairRunnerSchema,
  pairingCodeResponseSchema,
  patchRunnerSchema,
  runnerDeviceListSchema,
  runnerDeviceSchema,
  type InvokeRunnerDto,
  type PairRunnerDto,
  type PatchRunnerDto,
} from './dto.js';

@ApiTags('Runners')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('runners')
export class RunnerController {
  constructor(
    private readonly registry: RunnerRegistry,
    private readonly invokeForwarder: InvokeForwarder,
    private readonly sessions: RunnerSessions,
  ) {}

  @Post('pairing-codes')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'createRunnerPairingCode',
    summary: 'Create a short-lived runner pairing code',
  })
  @SerializeOptions({ schema: pairingCodeResponseSchema })
  async createPairingCode(@CurrentUser() user: UserPayload) {
    return unwrapResult(this.registry.createPairingCode(user.sub));
  }

  @Public()
  @Post('pair')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'pairRunner',
    summary: 'Pair a lucent-runner with a one-time code',
  })
  @SerializeOptions({ schema: pairRunnerResponseSchema })
  async pair(@Body({ schema: pairRunnerSchema }) body: PairRunnerDto) {
    return unwrapResult(
      this.registry.pair({
        code: body.code,
        displayName: body.displayName,
        platform: body.platform,
        ...(body.capabilities !== undefined
          ? { capabilities: body.capabilities }
          : {}),
        ...(body.protocolVersion !== undefined
          ? { protocolVersion: body.protocolVersion }
          : {}),
      }),
    );
  }

  @Get()
  @ApiOperation({
    operationId: 'listRunners',
    summary: 'List paired runner devices for the current user',
  })
  @SerializeOptions({ schema: runnerDeviceListSchema })
  async list(@CurrentUser() user: UserPayload) {
    const items = await unwrapResult(this.registry.listDevices(user.sub));
    const onlineIds = new Set(
      this.sessions.listForUser(user.sub).map((session) => session.deviceId),
    );
    return {
      items: items.map((item) => ({
        ...item,
        online: onlineIds.has(item.id),
      })),
    };
  }

  @Delete(':id')
  @ApiOperation({
    operationId: 'revokeRunner',
    summary: 'Revoke a runner device token',
  })
  @SerializeOptions({ schema: deletedSchema })
  async revoke(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.registry.revokeDevice(user.sub, id));
  }

  @Patch(':id')
  @ApiOperation({
    operationId: 'patchRunner',
    summary: 'Update display name, permission tier, or approved capabilities',
  })
  @SerializeOptions({ schema: runnerDeviceSchema })
  async patch(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: patchRunnerSchema }) body: PatchRunnerDto,
  ) {
    const item = await unwrapResult(
      this.registry.patchDevice(user.sub, id, {
        ...(body.displayName !== undefined
          ? { displayName: body.displayName }
          : {}),
        ...(body.permissionTier !== undefined
          ? { permissionTier: body.permissionTier }
          : {}),
        ...(body.approvedCapabilities !== undefined
          ? { approvedCapabilities: body.approvedCapabilities }
          : {}),
        ...(body.memoryMode !== undefined
          ? { memoryMode: body.memoryMode }
          : {}),
        ...(body.workspacePack !== undefined
          ? { workspacePack: body.workspacePack }
          : {}),
      }),
    );
    const live = this.sessions.get(id);
    if (live != null && body.memoryMode !== undefined) {
      live.memoryMode = item.memoryMode;
    }
    if (live != null && body.approvedCapabilities !== undefined) {
      live.approvedCapabilities = item.approvedCapabilities;
    }
    if (live != null && body.permissionTier !== undefined) {
      live.permissionTier = item.permissionTier;
    }
    return {
      ...item,
      online: live != null,
    };
  }

  @Post(':id/invoke')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'invokeRunner',
    summary: 'Forward an invoke command to an online lucent-runner',
  })
  @SerializeOptions({ schema: invokeRunnerResponseSchema })
  async invoke(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: invokeRunnerSchema }) body: InvokeRunnerDto,
  ) {
    return unwrapResult(
      this.invokeForwarder.invoke({
        userId: user.sub,
        deviceId: id,
        command: body.command,
        ...(body.params !== undefined ? { params: body.params } : {}),
        ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
      }),
    );
  }
}

registerResponseSchema({
  path: '/api/v1/runners/pairing-codes',
  method: 'post',
  componentName: 'RunnerPairingCodeResponse',
  schema: pairingCodeResponseSchema,
  description: 'Short-lived pairing code.',
});

registerResponseSchema({
  path: '/api/v1/runners/pair',
  method: 'post',
  componentName: 'PairRunnerResponse',
  schema: pairRunnerResponseSchema,
  description: 'Device token after pairing.',
});

registerResponseSchema({
  path: '/api/v1/runners',
  method: 'get',
  componentName: 'RunnerDeviceListResponse',
  schema: runnerDeviceListSchema,
  description: 'Paired runners with online presence.',
});

registerResponseSchema({
  path: '/api/v1/runners/{id}',
  method: 'delete',
  componentName: 'RunnerDeletedResponse',
  schema: deletedSchema,
  description: 'Runner revoked.',
});

registerResponseSchema({
  path: '/api/v1/runners/{id}',
  method: 'patch',
  componentName: 'RunnerDeviceResponse',
  schema: runnerDeviceSchema,
  description: 'Updated runner device.',
});

registerResponseSchema({
  path: '/api/v1/runners/{id}/invoke',
  method: 'post',
  componentName: 'InvokeRunnerResponse',
  schema: invokeRunnerResponseSchema,
  description: 'Invoke result from lucent-runner.',
});
