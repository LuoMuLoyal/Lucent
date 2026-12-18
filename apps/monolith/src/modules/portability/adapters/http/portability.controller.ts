import { Controller, Get, Header, Req, SerializeOptions } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';

import {
  extractAuthRequestContext,
  ProblemDetailsDto,
} from '../../../../common/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { PortabilityService } from '../../application/services/portability.service.js';
import { userDataExportSchema } from './dto/export-response.js';

@ApiTags('Data Portability')
@ApiBearerAuth('access-token')
@Controller('portability')
export class PortabilityController {
  constructor(
    private readonly service: PortabilityService,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    operationId: 'exportUserData',
    summary: 'Export raw user health data as portable JSON',
  })
  @ApiResponse({
    status: 200,
    description:
      'Complete portable JSON document of the authenticated user health data.',
  })
  @ApiResponse({
    status: 404,
    description: 'User not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: userDataExportSchema })
  async export(
    @CurrentUser() user: UserPayload,
    @Req() request: FastifyRequest,
  ) {
    const result = await unwrapResult(this.service.export(user.sub));
    this.auditLogService.logFireAndForget({
      ...extractAuthRequestContext(request),
      userId: user.sub,
      action: 'data_portability.export',
      resourceType: 'data_export',
      resourceId: user.sub,
      metadata: { schemaVersion: result.schemaVersion },
    });
    return result;
  }
}

registerResponseSchema({
  path: '/api/v1/user/portability',
  method: 'get',
  componentName: 'UserDataExportResponse',
  schema: userDataExportSchema,
  description:
    'Complete portable JSON document of the authenticated user health data.',
});
