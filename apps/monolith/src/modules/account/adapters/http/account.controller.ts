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
  Req,
  SerializeOptions,
} from '@nestjs/common';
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
import { CredentialsSelfService } from '../../../auth/index.js';
import { DeleteAccount } from '../../../auth/index.js';

import type { UserPayload } from '../../../auth/index.js';
import { CurrentUser } from '../../../auth/index.js';
import {
  changeEmailSchema,
  changePasswordSchema,
  deleteAccountSchema,
  setPasswordSchema,
} from '../../../auth/index.js';
import type {
  ChangeEmailDto,
  ChangePasswordDto,
  DeleteAccountDto,
  SetPasswordDto,
} from '../../../auth/index.js';
import { Account } from '../../application/use_cases/account.js';
import { accountDataSchema, accountEmailDataSchema } from './dto/response.js';
import { unlinkIdentitySchema } from './dto/unlink-identity.js';
import type { UnlinkIdentityDto } from './dto/unlink-identity.js';
import { updateAccountSchema } from './dto/update.js';
import type { UpdateAccountDto } from './dto/update.js';

@ApiTags('Account')
@ApiBearerAuth('access-token')
@Controller('account')
export class AccountController {
  constructor(
    private readonly accountService: Account,
    private readonly credentials: CredentialsSelfService,
    private readonly deleteAccountUseCase: DeleteAccount,
    private readonly auditLogService: AuditLogService,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'getAccount',
    summary: 'Get authenticated account profile',
  })
  @ApiResponse({
    status: 200,
    description: 'Authenticated account profile.',
  })
  @ApiResponse({
    status: 404,
    description: 'Account not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: accountDataSchema })
  async getAccount(@CurrentUser() user: UserPayload) {
    return unwrapResult(this.accountService.get(user.sub));
  }

  @Patch()
  @ApiOperation({
    operationId: 'updateAccount',
    summary: 'Update authenticated account profile',
  })
  @ApiResponse({
    status: 200,
    description: 'Updated authenticated account profile.',
  })
  @ApiResponse({
    status: 404,
    description: 'Account not found',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: accountDataSchema })
  async updateAccount(
    @CurrentUser() user: UserPayload,
    @Body({ schema: updateAccountSchema }) dto: UpdateAccountDto,
  ) {
    return unwrapResult(this.accountService.update(user.sub, dto));
  }

  @Post('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'changePassword',
    summary: 'Change authenticated account password',
  })
  @ApiResponse({ status: 204, description: 'Password changed.' })
  @ApiResponse({
    status: 401,
    description:
      'Wrong password (AUTH_WRONG_PASSWORD) or no password set (AUTH_PASSWORD_NOT_SET)',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Account not found',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many failed re-authentication attempts',
    type: ProblemDetailsDto,
  })
  async changePassword(
    @CurrentUser() user: UserPayload,
    @Body({ schema: changePasswordSchema }) dto: ChangePasswordDto,
    @Req() request: FastifyRequest,
  ) {
    await unwrapResult(this.credentials.changePassword(user.sub, dto));
    this.auditLogService.logFireAndForget({
      ...extractAuthRequestContext(request),
      userId: user.sub,
      action: 'password.change',
    });
    return;
  }

  @Post('set-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'setPassword',
    summary:
      'Set initial password for OAuth-only account using email verification',
  })
  @ApiResponse({ status: 204, description: 'Password set.' })
  @ApiResponse({
    status: 400,
    description:
      'Verification code expired or does not match, or target email is missing',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Account not found',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Password already set or email already in use',
    type: ProblemDetailsDto,
  })
  async setPassword(
    @CurrentUser() user: UserPayload,
    @Body({ schema: setPasswordSchema }) dto: SetPasswordDto,
    @Req() request: FastifyRequest,
  ) {
    await unwrapResult(this.credentials.setPassword(user.sub, dto));
    this.auditLogService.logFireAndForget({
      ...extractAuthRequestContext(request),
      userId: user.sub,
      action: 'password.set',
    });
    return;
  }

  @Post('email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'changeEmail',
    summary: 'Change authenticated account email',
  })
  @ApiResponse({
    status: 200,
    description: 'Updated account email with verification time.',
  })
  @ApiResponse({
    status: 400,
    description: 'Verification code expired or does not match',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 401,
    description:
      'Wrong password (AUTH_WRONG_PASSWORD) or no password set (AUTH_PASSWORD_NOT_SET)',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Account not found',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Email already in use',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many failed re-authentication attempts',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: accountEmailDataSchema })
  async changeEmail(
    @CurrentUser() user: UserPayload,
    @Body({ schema: changeEmailSchema }) dto: ChangeEmailDto,
    @Req() request: FastifyRequest,
  ) {
    const updated = await unwrapResult(
      this.credentials.changeEmail(user.sub, dto),
    );
    this.auditLogService.logFireAndForget({
      ...extractAuthRequestContext(request),
      userId: user.sub,
      action: 'email.change',
      metadata: { email: updated.email },
    });
    return {
      email: updated.email,
      emailVerifiedAt: updated.emailVerifiedAt?.toISOString() ?? null,
    };
  }

  @Delete('identities/:identityId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'unlinkIdentity',
    summary: 'Unlink authenticated account OAuth identity',
  })
  @ApiResponse({
    status: 200,
    description: 'Account profile with the identity unlinked.',
  })
  @ApiResponse({
    status: 401,
    description:
      'Wrong password (AUTH_WRONG_PASSWORD) or no password set (AUTH_PASSWORD_NOT_SET)',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 403,
    description:
      'Cannot unlink the last identity while the account has no password',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Account or identity not found',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many failed re-authentication attempts',
    type: ProblemDetailsDto,
  })
  @SerializeOptions({ schema: accountDataSchema })
  async unlinkIdentity(
    @CurrentUser() user: UserPayload,
    @Param('identityId') identityId: string,
    @Body({ schema: unlinkIdentitySchema }) dto: UnlinkIdentityDto,
    @Req() request: FastifyRequest,
  ) {
    const result = await unwrapResult(
      this.accountService.unlinkIdentity(user.sub, identityId, dto),
    );
    this.auditLogService.logFireAndForget({
      ...extractAuthRequestContext(request),
      userId: user.sub,
      action: 'identity.unlink',
      resourceType: 'identity',
      resourceId: identityId,
    });
    return result;
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'deleteAccount',
    summary: 'Delete authenticated account',
  })
  @ApiResponse({ status: 204, description: 'Account deleted.' })
  @ApiResponse({
    status: 400,
    description:
      'Verification code expired or does not match, or neither password nor code provided',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 401,
    description:
      'Wrong password (AUTH_WRONG_PASSWORD), no password set (AUTH_PASSWORD_NOT_SET), or OAuth-only code mismatch',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Account not found',
    type: ProblemDetailsDto,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many failed re-authentication attempts',
    type: ProblemDetailsDto,
  })
  async deleteAccount(
    @CurrentUser() user: UserPayload,
    @Body({ schema: deleteAccountSchema }) dto: DeleteAccountDto,
    @Req() request: FastifyRequest,
  ) {
    await unwrapResult(this.deleteAccountUseCase.execute(user.sub, dto));
    this.auditLogService.logFireAndForget({
      ...extractAuthRequestContext(request),
      userId: user.sub,
      action: 'account.delete',
    });
    return;
  }
}

registerResponseSchema({
  path: '/api/v1/account',
  method: 'get',
  componentName: 'AccountResponse',
  schema: accountDataSchema,
  description: 'Authenticated account profile.',
});

registerResponseSchema({
  path: '/api/v1/account',
  method: 'patch',
  componentName: 'AccountResponse',
  schema: accountDataSchema,
  description: 'Updated authenticated account profile.',
});

registerResponseSchema({
  path: '/api/v1/account/email',
  method: 'post',
  componentName: 'AccountEmailResponse',
  schema: accountEmailDataSchema,
  description: 'Updated account email with verification time.',
});

registerResponseSchema({
  path: '/api/v1/account/identities/{identityId}',
  method: 'delete',
  componentName: 'AccountResponse',
  schema: accountDataSchema,
  description: 'Account profile with the identity unlinked.',
});
