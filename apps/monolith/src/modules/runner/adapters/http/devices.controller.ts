import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser, JwtAuthGuard, Public } from '../../../auth/index.js';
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
      }),
    );
    return {
      ...item,
      online: this.sessions.get(id) != null,
    };
  }

  @Post(':id/invoke')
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
