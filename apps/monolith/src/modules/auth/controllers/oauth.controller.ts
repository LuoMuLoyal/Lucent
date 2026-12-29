import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  SerializeOptions,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';

import {
  extractAuthRequestContext,
  ProblemDetailsDto,
} from '../../../common/index.js';
import { registerResponseSchema } from '../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../common/result/index.js';
import { AuthOAuthFacadeService } from '../application/services/oauth-facade.js';
import {
  oauthAuthorizeSchema,
  oauthCallbackSchema,
} from '../dto/shared/oauth.dto.js';
import type {
  OAuthAuthorizeDto,
  OAuthCallbackDto,
} from '../dto/shared/oauth.dto.js';
import {
  authProvidersResponseSchema,
  loginResponseSchema,
  oauthAuthorizeResponseSchema,
} from '../dto/shared/auth-responses.dto.js';
import { buildAuthResponse } from './auth-response.helper.js';
import { Public } from '../decorators/public.decorator.js';

@ApiTags('Auth')
@Public()
@Controller('auth')
export class OAuthController {
  constructor(private readonly oauthFacade: AuthOAuthFacadeService) {}

  // ── GET /api/v1/auth/providers ───────────────────────────────

  @Get('providers')
  @ApiOperation({
    operationId: 'listAuthProviders',
    summary: 'List enabled external login providers',
  })
  @ApiResponse({
    status: 200,
    description: 'Configured external login providers in fixed order.',
  })
  @SerializeOptions({ schema: authProvidersResponseSchema })
  listAuthProviders() {
    return { providers: this.oauthFacade.listProviders() };
  }

  // ── POST /api/v1/auth/oauth/:provider/authorize ──────────────

  @Post('oauth/:provider/authorize')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'createOAuthAuthorizeUrl',
    summary: 'Create OIDC authorize URL',
  })
  @ApiResponse({
    status: 200,
    description: 'OIDC authorize URL with state, PKCE challenge and expiry.',
  })
  @SerializeOptions({ schema: oauthAuthorizeResponseSchema })
  @ApiResponse({
    status: 400,
    description: 'Invalid provider or callback URI',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 503,
    description: 'Authentication method unavailable',
    type: ProblemDetailsDto,
  })
  async createOAuthAuthorizeUrl(
    @Param('provider') provider: string,
    @Body({ schema: oauthAuthorizeSchema }) dto?: OAuthAuthorizeDto,
  ) {
    return unwrapResult(this.oauthFacade.createAuthorizeUrl(provider, dto));
  }

  // ── POST /api/v1/auth/oauth/:provider/callback ───────────────

  @Post('oauth/:provider/callback')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'loginWithOAuth',
    summary: 'OIDC callback login',
  })
  @ApiResponse({
    status: 200,
    description: 'Authenticated user with token pair.',
  })
  @SerializeOptions({ schema: loginResponseSchema })
  @ApiResponse({
    status: 400,
    description: 'Invalid OAuth state or missing/malformed callback credential',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 401,
    description: 'OIDC sign-in failed',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Email is already used by another account',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 502,
    description:
      'OIDC provider rejected the exchange or returned an unusable profile',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 503,
    description: 'Authentication method unavailable',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 504,
    description: 'OIDC provider timed out',
    type: ProblemDetailsDto,
  })
  async loginWithOAuth(
    @Param('provider') provider: string,
    @Body({ schema: oauthCallbackSchema }) dto: OAuthCallbackDto,
    @Req() request: FastifyRequest,
  ) {
    const result = await unwrapResult(
      this.oauthFacade.loginWithOAuth(
        provider,
        dto,
        extractAuthRequestContext(request),
      ),
    );
    return buildAuthResponse(result.user, result);
  }
}

registerResponseSchema({
  path: '/api/v1/auth/providers',
  method: 'get',
  componentName: 'AuthProvidersResponse',
  schema: authProvidersResponseSchema,
  description: 'Configured external login providers in fixed order.',
});

registerResponseSchema({
  path: '/api/v1/auth/oauth/{provider}/authorize',
  method: 'post',
  componentName: 'OAuthAuthorizeResponse',
  schema: oauthAuthorizeResponseSchema,
  description: 'OIDC authorize URL with state, PKCE challenge and expiry.',
});

registerResponseSchema({
  path: '/api/v1/auth/oauth/{provider}/callback',
  method: 'post',
  componentName: 'LoginResponse',
  schema: loginResponseSchema,
  description: 'Authenticated user with token pair.',
});
