import {
  Body,
  ConflictException,
  Controller,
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
import { unwrapResult } from '../../../../common/result/index.js';
import { ReadInstalls } from '../../application/use_cases/read-installs.js';
import { SaveInstall } from '../../application/use_cases/save-install.js';
import type { PluginInstallState } from '../../domain/install/install.js';
import {
  pluginInstallListResponseSchema,
  pluginInstallResponseSchema,
} from './dto/response.js';
import {
  savePluginInstallSchema,
  type SavePluginInstallDto,
} from './dto/save-install.js';

@ApiTags('Plugins')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('plugins/installs')
export class InstallsController {
  constructor(
    private readonly readInstalls: ReadInstalls,
    private readonly saveInstall: SaveInstall,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listPluginInstalls',
    summary: 'List plugin install/enable state for the authenticated user',
  })
  @SerializeOptions({ schema: pluginInstallListResponseSchema })
  async list(@CurrentUser() user: UserPayload) {
    const items = await this.readInstalls.list(user.sub);
    return { items: items.map(toWire) };
  }

  @Put(':pluginId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'savePluginInstall',
    summary: 'Create or update install/enable state for one plugin',
  })
  @ApiParam({
    name: 'pluginId',
    description: 'Plugin id from the directory (e.g. luminous.ocr).',
  })
  @SerializeOptions({ schema: pluginInstallResponseSchema })
  async save(
    @CurrentUser() user: UserPayload,
    @Param('pluginId') pluginId: string,
    @Body({ schema: savePluginInstallSchema }) body: SavePluginInstallDto,
  ) {
    const result = await unwrapResult(
      this.saveInstall.execute({
        userId: user.sub,
        pluginId,
        version: body.version,
        enabled: body.enabled,
        ifVersion: body.ifVersion,
      }),
    );

    if ('conflict' in result) {
      throw new ConflictException({
        code: 'PLUGIN_REVISION_CONFLICT',
        errors: {
          current: result.conflict == null ? null : toWire(result.conflict),
        },
      });
    }

    return toWire(result.saved);
  }
}

function toWire(state: PluginInstallState) {
  return {
    pluginId: state.pluginId,
    version: state.version,
    enabled: state.enabled,
    revision: state.revision,
    updatedAt: state.updatedAt.toISOString(),
  };
}

registerResponseSchema({
  path: '/api/v1/plugins/installs',
  method: 'get',
  componentName: 'PluginInstallListResponse',
  schema: pluginInstallListResponseSchema,
});

registerResponseSchema({
  path: '/api/v1/plugins/installs/{pluginId}',
  method: 'put',
  componentName: 'PluginInstallResponse',
  schema: pluginInstallResponseSchema,
});
