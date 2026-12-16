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
  Put,
  Query,
  SerializeOptions,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser, JwtAuthGuard } from '../../../auth/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { ModelsService } from '../../application/services/models.js';
import { ModelProbeService } from '../../application/services/probes.js';
import {
  catalogQuerySchema,
  createConnectionSchema,
  createModelSchema,
  createProviderSchema,
  discoverModelsSchema,
  pageQuerySchema,
  patchConnectionSchema,
  patchModelSchema,
  patchProviderSchema,
  putSelectionSchema,
  type CatalogQueryDto,
  type CreateConnectionDto,
  type CreateModelDto,
  type CreateProviderDto,
  type DiscoverModelsDto,
  type PageQueryDto,
  type PatchConnectionDto,
  type PatchModelDto,
  type PatchProviderDto,
  type PutSelectionDto,
} from './dto/inputs.js';
import {
  catalogListSchema,
  configuredModelTestResultSchema,
  discoveryResultSchema,
  oauthAttemptReservedSchema,
  oauthUnavailableSchema,
  providerTestResultSchema,
  catalogTemplateDetailSchema,
  connectionViewResponseSchema,
  deletedModelResourceSchema,
  modelListSchema,
  modelViewSchema,
  providerListSchema,
  providerViewSchema,
  selectionViewSchema,
} from './dto/responses.js';

const BASE = '/api/v1/user/models';

@ApiTags('User Models')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('models')
export class ModelsController {
  constructor(
    private readonly models: ModelsService,
    private readonly probes: ModelProbeService,
  ) {}

  // ─── Catalog ────────────────────────────────────────────────────────────

  @Get('catalog')
  @ApiOperation({
    operationId: 'listModelCatalogTemplates',
    summary: 'Built-in model provider templates available to add',
  })
  @SerializeOptions({ schema: catalogListSchema })
  listCatalog(@Query({ schema: catalogQuerySchema }) query: CatalogQueryDto) {
    return this.models.listCatalog(query);
  }

  @Get('catalog/:key')
  @ApiOperation({
    operationId: 'getModelCatalogTemplate',
    summary: 'One built-in model provider template with its catalog models',
  })
  @SerializeOptions({ schema: catalogTemplateDetailSchema })
  getCatalogTemplate(@Param('key') key: string) {
    return this.models.getCatalogTemplate(key);
  }

  // ─── Providers ──────────────────────────────────────────────────────────

  @Get('providers')
  @ApiOperation({
    operationId: 'listModelProviders',
    summary: 'List user-configured model providers',
  })
  @SerializeOptions({ schema: providerListSchema })
  listProviders(
    @CurrentUser() user: UserPayload,
    @Query({ schema: pageQuerySchema }) query: PageQueryDto,
  ) {
    return this.models.listProviders(user.sub, query);
  }

  @Get('providers/:id')
  @ApiOperation({
    operationId: 'getModelProvider',
    summary: 'Get one user-configured model provider',
  })
  @SerializeOptions({ schema: providerViewSchema })
  getProvider(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return this.models.getProvider(user.sub, id);
  }

  @Post('providers')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'createModelProvider',
    summary: 'Create a provider from a built-in template or a custom gateway',
  })
  @SerializeOptions({ schema: providerViewSchema })
  createProvider(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createProviderSchema }) body: CreateProviderDto,
  ) {
    return this.models.createProvider(user.sub, body);
  }

  @Patch('providers/:id')
  @ApiOperation({
    operationId: 'updateModelProvider',
    summary: 'Update a user-configured model provider',
  })
  @SerializeOptions({ schema: providerViewSchema })
  patchProvider(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: patchProviderSchema }) body: PatchProviderDto,
  ) {
    return this.models.patchProvider(user.sub, id, body);
  }

  @Delete('providers/:id')
  @ApiOperation({
    operationId: 'deleteModelProvider',
    summary: 'Delete an empty model provider',
  })
  @SerializeOptions({ schema: deletedModelResourceSchema })
  deleteProvider(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return this.models.deleteProvider(user.sub, id);
  }

  // ─── Connections ────────────────────────────────────────────────────────

  @Post('providers/:id/connections')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'createModelConnection',
    summary: 'Attach a credential-bearing connection to a provider',
  })
  @SerializeOptions({ schema: providerViewSchema })
  createConnection(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: createConnectionSchema }) body: CreateConnectionDto,
  ) {
    return this.models.createConnectionForProvider(user.sub, id, body);
  }

  @Patch('connections/:id')
  @ApiOperation({
    operationId: 'updateModelConnection',
    summary: 'Update or replace credentials on a model connection',
  })
  @SerializeOptions({ schema: connectionViewResponseSchema })
  patchConnection(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: patchConnectionSchema }) body: PatchConnectionDto,
  ) {
    return this.models.patchConnection(user.sub, id, body);
  }

  @Delete('connections/:id')
  @ApiOperation({
    operationId: 'deleteModelConnection',
    summary: 'Delete a model connection and its credentials',
  })
  @SerializeOptions({ schema: deletedModelResourceSchema })
  deleteConnection(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return this.models.deleteConnection(user.sub, id);
  }

  // ─── Configured models ──────────────────────────────────────────────────

  @Get('configured')
  @ApiOperation({
    operationId: 'listConfiguredModels',
    summary: 'List models the user configured',
  })
  @SerializeOptions({ schema: modelListSchema })
  listModels(
    @CurrentUser() user: UserPayload,
    @Query({ schema: pageQuerySchema }) query: PageQueryDto,
  ) {
    return this.models.listModels(user.sub, query);
  }

  @Post('configured')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'createConfiguredModel',
    summary: 'Add a model under one of the user providers',
  })
  @SerializeOptions({ schema: modelViewSchema })
  createModel(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createModelSchema }) body: CreateModelDto,
  ) {
    return this.models.createModel(user.sub, body);
  }

  @Patch('configured/:id')
  @ApiOperation({
    operationId: 'updateConfiguredModel',
    summary: 'Update a configured model',
  })
  @SerializeOptions({ schema: modelViewSchema })
  patchModel(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body({ schema: patchModelSchema }) body: PatchModelDto,
  ) {
    return this.models.patchModel(user.sub, id, body);
  }

  @Delete('configured/:id')
  @ApiOperation({
    operationId: 'deleteConfiguredModel',
    summary: 'Delete a model that is not currently selected',
  })
  @SerializeOptions({ schema: deletedModelResourceSchema })
  deleteModel(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return this.models.deleteModel(user.sub, id);
  }

  // ─── Discovery / tests / reserved OAuth ─────────────────────────────────

  @Post('discover-models')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'discoverModels',
    summary: 'Probe a draft custom endpoint for candidate model ids',
  })
  @SerializeOptions({ schema: discoveryResultSchema })
  discoverModels(
    @Body({ schema: discoverModelsSchema }) body: DiscoverModelsDto,
  ) {
    return this.probes.discoverModels(body);
  }

  @Post('providers/:id/test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'testModelProvider',
    summary: 'Validate a saved provider and list its models when supported',
  })
  @SerializeOptions({ schema: providerTestResultSchema })
  testProvider(@CurrentUser() user: UserPayload, @Param('id') id: string) {
    return this.probes.testProvider(user.sub, id);
  }

  @Post('configured/:id/test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'testConfiguredModel',
    summary: 'Run a bounded inference probe with a saved model configuration',
  })
  @SerializeOptions({ schema: configuredModelTestResultSchema })
  testConfiguredModel(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    return this.probes.testConfiguredModel(user.sub, id);
  }

  @Post('connections/:id/oauth/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'startModelConnectionOAuth',
    summary: 'Reserved OAuth authorization start (returns unavailable for now)',
  })
  @SerializeOptions({ schema: oauthUnavailableSchema })
  startConnectionOAuth(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    return this.probes.startOAuth(user.sub, id);
  }

  @Get('oauth/authorizations/:attemptId')
  @ApiOperation({
    operationId: 'getModelOAuthAttempt',
    summary: 'Reserved OAuth attempt status (returns unavailable for now)',
  })
  @SerializeOptions({ schema: oauthAttemptReservedSchema })
  getOAuthAttempt(
    @CurrentUser() user: UserPayload,
    @Param('attemptId') attemptId: string,
  ) {
    return this.probes.getOAuthAttempt(user.sub, attemptId);
  }

  @Post('oauth/authorizations/:attemptId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'cancelModelOAuthAttempt',
    summary: 'Reserved OAuth attempt cancel (returns unavailable for now)',
  })
  @SerializeOptions({ schema: oauthAttemptReservedSchema })
  cancelOAuthAttempt(
    @CurrentUser() user: UserPayload,
    @Param('attemptId') attemptId: string,
  ) {
    return this.probes.cancelOAuthAttempt(user.sub, attemptId);
  }

  // ─── Selection ──────────────────────────────────────────────────────────

  @Get('selection')
  @ApiOperation({
    operationId: 'getModelSelection',
    summary: 'Get the effective assistant model selection',
  })
  @SerializeOptions({ schema: selectionViewSchema })
  getSelection(@CurrentUser() user: UserPayload) {
    return this.models.getSelection(user.sub);
  }

  @Put('selection')
  @ApiOperation({
    operationId: 'putModelSelection',
    summary: 'Select a user model or follow the deployment default',
  })
  @SerializeOptions({ schema: selectionViewSchema })
  putSelection(
    @CurrentUser() user: UserPayload,
    @Body({ schema: putSelectionSchema }) body: PutSelectionDto,
  ) {
    return this.models.putSelection(user.sub, body);
  }
}

registerResponseSchema({
  path: `${BASE}/catalog`,
  method: 'get',
  componentName: 'ModelCatalogListResponse',
  schema: catalogListSchema,
  description: 'Built-in model provider templates.',
});

registerResponseSchema({
  path: `${BASE}/catalog/{key}`,
  method: 'get',
  componentName: 'ModelCatalogTemplateResponse',
  schema: catalogTemplateDetailSchema,
  description: 'One built-in model provider template.',
});

registerResponseSchema({
  path: `${BASE}/providers`,
  method: 'get',
  componentName: 'ModelProviderListResponse',
  schema: providerListSchema,
  description: 'User-configured model providers.',
});

registerResponseSchema({
  path: `${BASE}/providers`,
  method: 'post',
  componentName: 'ModelProviderResponse',
  schema: providerViewSchema,
  description: 'Created model provider.',
});

registerResponseSchema({
  path: `${BASE}/providers/{id}`,
  method: 'get',
  componentName: 'ModelProviderResponse',
  schema: providerViewSchema,
  description: 'One model provider.',
});

registerResponseSchema({
  path: `${BASE}/providers/{id}`,
  method: 'patch',
  componentName: 'ModelProviderResponse',
  schema: providerViewSchema,
  description: 'Updated model provider.',
});

registerResponseSchema({
  path: `${BASE}/providers/{id}`,
  method: 'delete',
  componentName: 'ModelResourceDeletedResponse',
  schema: deletedModelResourceSchema,
  description: 'Provider deleted.',
});

registerResponseSchema({
  path: `${BASE}/providers/{id}/connections`,
  method: 'post',
  componentName: 'ModelProviderResponse',
  schema: providerViewSchema,
  description: 'Provider with the new connection.',
});

registerResponseSchema({
  path: `${BASE}/connections/{id}`,
  method: 'patch',
  componentName: 'ModelConnectionResponse',
  schema: connectionViewResponseSchema,
  description: 'Updated model connection.',
});

registerResponseSchema({
  path: `${BASE}/connections/{id}`,
  method: 'delete',
  componentName: 'ModelResourceDeletedResponse',
  schema: deletedModelResourceSchema,
  description: 'Connection deleted.',
});

registerResponseSchema({
  path: `${BASE}/configured`,
  method: 'get',
  componentName: 'ConfiguredModelListResponse',
  schema: modelListSchema,
  description: 'Configured models.',
});

registerResponseSchema({
  path: `${BASE}/configured`,
  method: 'post',
  componentName: 'ConfiguredModelResponse',
  schema: modelViewSchema,
  description: 'Created configured model.',
});

registerResponseSchema({
  path: `${BASE}/configured/{id}`,
  method: 'patch',
  componentName: 'ConfiguredModelResponse',
  schema: modelViewSchema,
  description: 'Updated configured model.',
});

registerResponseSchema({
  path: `${BASE}/configured/{id}`,
  method: 'delete',
  componentName: 'ModelResourceDeletedResponse',
  schema: deletedModelResourceSchema,
  description: 'Configured model deleted.',
});

registerResponseSchema({
  path: `${BASE}/selection`,
  method: 'get',
  componentName: 'ModelSelectionResponse',
  schema: selectionViewSchema,
  description: 'Assistant model selection.',
});

registerResponseSchema({
  path: `${BASE}/selection`,
  method: 'put',
  componentName: 'ModelSelectionResponse',
  schema: selectionViewSchema,
  description: 'Updated assistant model selection.',
});

registerResponseSchema({
  path: `${BASE}/discover-models`,
  method: 'post',
  componentName: 'ModelDiscoveryResponse',
  schema: discoveryResultSchema,
  description: 'Candidate models discovered from a draft endpoint.',
});

registerResponseSchema({
  path: `${BASE}/providers/{id}/test`,
  method: 'post',
  componentName: 'ModelProviderTestResponse',
  schema: providerTestResultSchema,
  description: 'Provider validation result.',
});

registerResponseSchema({
  path: `${BASE}/configured/{id}/test`,
  method: 'post',
  componentName: 'ConfiguredModelTestResponse',
  schema: configuredModelTestResultSchema,
  description: 'Bounded configured-model inference probe result.',
});

registerResponseSchema({
  path: `${BASE}/connections/{id}/oauth/start`,
  method: 'post',
  componentName: 'ModelOAuthUnavailableResponse',
  schema: oauthUnavailableSchema,
  description: 'OAuth authorization is reserved and currently unavailable.',
});

registerResponseSchema({
  path: `${BASE}/oauth/authorizations/{attemptId}`,
  method: 'get',
  componentName: 'ModelOAuthAttemptReservedResponse',
  schema: oauthAttemptReservedSchema,
  description: 'Reserved OAuth attempt status.',
});

registerResponseSchema({
  path: `${BASE}/oauth/authorizations/{attemptId}/cancel`,
  method: 'post',
  componentName: 'ModelOAuthAttemptReservedResponse',
  schema: oauthAttemptReservedSchema,
  description: 'Reserved OAuth attempt cancellation.',
});
