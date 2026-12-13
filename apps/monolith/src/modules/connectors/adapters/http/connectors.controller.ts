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
  Query,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser, JwtAuthGuard, Public } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { ConnectorService } from '../../application/connector.service.js';
import {
  connectorCatalogSchema,
  connectorExportSchema,
  connectorImportResultSchema,
  connectorListSchema,
  connectorProbeSchema,
  connectorToolsSchema,
  connectorViewSchema,
  createConnectorSchema,
  deletedSchema,
  importConnectorsSchema,
  listQuerySchema,
  oauthCallbackQuerySchema,
  oauthCompleteResponseSchema,
  oauthCompleteSchema,
  oauthStartResponseSchema,
  oauthStartSchema,
  patchConnectorSchema,
  type CreateConnectorDto,
  type ImportConnectorsDto,
  type ListQueryDto,
  type OauthCallbackQueryDto,
  type OauthCompleteDto,
  type OauthStartDto,
  type PatchConnectorDto,
} from './dto.js';

const DEFAULT_LIMIT = 50;

@ApiTags('Connectors')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('connectors')
export class ConnectorsController {
  constructor(private readonly connectors: ConnectorService) {}

  @Get()
  @ApiOperation({
    operationId: 'listConnectors',
    summary: 'List installed connectors',
  })
  @SerializeOptions({ schema: connectorListSchema })
  async list(
    @CurrentUser() user: UserPayload,
    @Query({ schema: listQuerySchema }) query: ListQueryDto,
  ) {
    return unwrapResult(
      this.connectors.list(user.sub, query.limit ?? DEFAULT_LIMIT),
    );
  }

  @Get('catalog')
  @ApiOperation({
    operationId: 'listConnectorCatalog',
    summary: 'Built-in connectors the user can install',
  })
  @SerializeOptions({ schema: connectorCatalogSchema })
  catalog() {
    return this.connectors.catalog();
  }

  @Get('export')
  @ApiOperation({
    operationId: 'exportConnectors',
    summary: 'Export installed connectors as a remote-only mcpServers document',
  })
  @SerializeOptions({ schema: connectorExportSchema })
  async exportServers(@CurrentUser() user: UserPayload) {
    return unwrapResult(this.connectors.exportServers(user.sub));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'createConnector',
    summary: 'Install a connector from the catalog or a remote URL',
  })
  @SerializeOptions({ schema: connectorViewSchema })
  async create(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createConnectorSchema }) body: CreateConnectorDto,
  ) {
    if (body.catalogId != null) {
      return unwrapResult(
        this.connectors.installCatalog(user.sub, body.catalogId, body.token),
      );
    }
    return unwrapResult(
      this.connectors.create(user.sub, {
        slug: body.slug ?? '',
        displayName: body.displayName ?? '',
        url: body.url ?? '',
        authMode: body.authMode ?? 'none',
        ...(body.transport !== undefined ? { transport: body.transport } : {}),
        ...(body.token !== undefined ? { token: body.token } : {}),
        ...(body.tokenIn !== undefined ? { tokenIn: body.tokenIn } : {}),
        ...(body.tokenName !== undefined ? { tokenName: body.tokenName } : {}),
        ...(body.staticHeaders !== undefined
          ? { staticHeaders: body.staticHeaders }
          : {}),
        ...(body.toolAllowList !== undefined
          ? { toolAllowList: body.toolAllowList }
          : {}),
        ...(body.toolDenyList !== undefined
          ? { toolDenyList: body.toolDenyList }
          : {}),
        ...(body.requireConfirm !== undefined
          ? { requireConfirm: body.requireConfirm }
          : {}),
        ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
        ...(body.oauthAuthorizationUrl !== undefined
          ? { oauthAuthorizationUrl: body.oauthAuthorizationUrl }
          : {}),
        ...(body.oauthTokenUrl !== undefined
          ? { oauthTokenUrl: body.oauthTokenUrl }
          : {}),
        ...(body.oauthClientId !== undefined
          ? { oauthClientId: body.oauthClientId }
          : {}),
        ...(body.oauthClientSecret !== undefined
          ? { oauthClientSecret: body.oauthClientSecret }
          : {}),
        ...(body.oauthScopes !== undefined
          ? { oauthScopes: body.oauthScopes }
          : {}),
        ...(body.oauthResource !== undefined
          ? { oauthResource: body.oauthResource }
          : {}),
      }),
    );
  }

  @Post('import')
  @ApiOperation({
    operationId: 'importConnectors',
    summary:
      'Import a Claude/Cursor/Kimi-style mcpServers document; stdio entries are rejected per-server',
  })
  @SerializeOptions({ schema: connectorImportResultSchema })
  async importServers(
    @CurrentUser() user: UserPayload,
    @Body({ schema: importConnectorsSchema }) body: ImportConnectorsDto,
  ) {
    return unwrapResult(
      this.connectors.importServers(user.sub, body.mcpServers),
    );
  }

  @Post('oauth/start')
  @ApiOperation({
    operationId: 'startConnectorOAuth',
    summary: 'Begin an OAuth authorization for one connector',
  })
  @SerializeOptions({ schema: oauthStartResponseSchema })
  async startOAuth(
    @CurrentUser() user: UserPayload,
    @Body({ schema: oauthStartSchema }) body: OauthStartDto,
  ) {
    return unwrapResult(
      this.connectors.startOAuth(user.sub, body.connectorId, body.callbackUri),
    );
  }

  @Post('oauth/complete')
  @ApiOperation({
    operationId: 'completeConnectorOAuth',
    summary: 'Exchange an authorization code the client pasted or received',
  })
  @SerializeOptions({ schema: oauthCompleteResponseSchema })
  async completeOAuth(
    @CurrentUser() user: UserPayload,
    @Body({ schema: oauthCompleteSchema }) body: OauthCompleteDto,
  ) {
    return unwrapResult(
      this.connectors.completeOAuth(user.sub, body.code, body.state),
    );
  }

  @Public()
  @Get('oauth/callback')
  @ApiOperation({
    operationId: 'connectorOAuthCallback',
    summary: 'Browser landing path for connector OAuth',
  })
  @SerializeOptions({ schema: oauthCompleteResponseSchema })
  async oauthCallback(
    @Query({ schema: oauthCallbackQuerySchema }) query: OauthCallbackQueryDto,
  ) {
    return unwrapResult(
      this.connectors.completeOAuth(null, query.code, query.state),
    );
  }

  @Get(':id')
  @ApiOperation({
    operationId: 'getConnector',
    summary: 'Get one installed connector',
  })
  @SerializeOptions({ schema: connectorViewSchema })
  async getOne(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.connectors.get(user.sub, id));
  }

  @Get(':id/tools')
  @ApiOperation({
    operationId: 'listConnectorTools',
    summary: 'Cached tools for one connector',
  })
  @SerializeOptions({ schema: connectorToolsSchema })
  async tools(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.connectors.tools(user.sub, id));
  }

  @Post(':id/probe')
  @ApiOperation({
    operationId: 'probeConnector',
    summary:
      'Probe connectivity without wiping the previous tool cache on failure',
  })
  @SerializeOptions({ schema: connectorProbeSchema })
  async probe(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.connectors.probe(user.sub, id));
  }

  @Post(':id/refresh')
  @ApiOperation({
    operationId: 'refreshConnector',
    summary:
      'Pull tools/list again; keeps the previous cache when the pull fails',
  })
  @SerializeOptions({ schema: connectorViewSchema })
  async refresh(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.connectors.refresh(user.sub, id));
  }

  @Patch(':id')
  @ApiOperation({
    operationId: 'updateConnector',
    summary: 'Update one connector',
  })
  @SerializeOptions({ schema: connectorViewSchema })
  async update(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: patchConnectorSchema }) body: PatchConnectorDto,
  ) {
    return unwrapResult(this.connectors.update(user.sub, id, body));
  }

  @Delete(':id')
  @ApiOperation({
    operationId: 'deleteConnector',
    summary: 'Remove one connector',
  })
  @SerializeOptions({ schema: deletedSchema })
  async remove(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return unwrapResult(this.connectors.remove(user.sub, id));
  }
}

registerResponseSchema({
  path: '/api/v1/connectors',
  method: 'get',
  componentName: 'ConnectorListResponse',
  schema: connectorListSchema,
  description: 'Installed connectors.',
});

registerResponseSchema({
  path: '/api/v1/connectors',
  method: 'post',
  componentName: 'ConnectorResponse',
  schema: connectorViewSchema,
  description: 'Installed connector.',
});

registerResponseSchema({
  path: '/api/v1/connectors/catalog',
  method: 'get',
  componentName: 'ConnectorCatalogResponse',
  schema: connectorCatalogSchema,
  description: 'Built-in connector catalog.',
});

registerResponseSchema({
  path: '/api/v1/connectors/export',
  method: 'get',
  componentName: 'ConnectorExportResponse',
  schema: connectorExportSchema,
  description: 'Remote-only mcpServers export.',
});

registerResponseSchema({
  path: '/api/v1/connectors/import',
  method: 'post',
  componentName: 'ConnectorImportResponse',
  schema: connectorImportResultSchema,
  description: 'Imported connectors plus per-server rejections.',
});

registerResponseSchema({
  path: '/api/v1/connectors/{id}',
  method: 'get',
  componentName: 'ConnectorResponse',
  schema: connectorViewSchema,
  description: 'One installed connector.',
});

registerResponseSchema({
  path: '/api/v1/connectors/{id}',
  method: 'patch',
  componentName: 'ConnectorResponse',
  schema: connectorViewSchema,
  description: 'Updated connector.',
});

registerResponseSchema({
  path: '/api/v1/connectors/{id}',
  method: 'delete',
  componentName: 'ConnectorDeletedResponse',
  schema: deletedSchema,
  description: 'Connector removed.',
});

registerResponseSchema({
  path: '/api/v1/connectors/{id}/tools',
  method: 'get',
  componentName: 'ConnectorToolsResponse',
  schema: connectorToolsSchema,
  description: 'Cached remote tools.',
});

registerResponseSchema({
  path: '/api/v1/connectors/{id}/probe',
  method: 'post',
  componentName: 'ConnectorProbeResponse',
  schema: connectorProbeSchema,
  description: 'Probe outcome for one connector.',
});

registerResponseSchema({
  path: '/api/v1/connectors/{id}/refresh',
  method: 'post',
  componentName: 'ConnectorResponse',
  schema: connectorViewSchema,
  description: 'Connector after a tools refresh.',
});

registerResponseSchema({
  path: '/api/v1/connectors/oauth/start',
  method: 'post',
  componentName: 'ConnectorOAuthStartResponse',
  schema: oauthStartResponseSchema,
  description: 'Authorization URL for a connector.',
});

registerResponseSchema({
  path: '/api/v1/connectors/oauth/complete',
  method: 'post',
  componentName: 'ConnectorOAuthCompleteResponse',
  schema: oauthCompleteResponseSchema,
  description: 'OAuth code exchanged.',
});

registerResponseSchema({
  path: '/api/v1/connectors/oauth/callback',
  method: 'get',
  componentName: 'ConnectorOAuthCompleteResponse',
  schema: oauthCompleteResponseSchema,
  description: 'Browser OAuth callback.',
});
