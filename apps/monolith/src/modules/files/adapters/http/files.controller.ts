import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../auth/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { ProblemDetailsDto } from '../../../../common/index.js';
import { registerResponseSchema } from '../../../../common/api/response-schema.registry.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { FilesService } from '../../application/use_cases/create-upload.js';
import { FileAttachmentsService } from '../../application/use_cases/attachments.js';
import {
  createFileUploadResponseSchema,
  createFileUploadSchema,
} from './dto/create-file-upload.dto.js';
import type { CreateFileUploadDto } from './dto/create-file-upload.dto.js';
import { deleteObjectQuerySchema } from './dto/delete-object.dto.js';
import type { DeleteObjectQueryDto } from './dto/delete-object.dto.js';
import {
  attachmentUploadResponseSchema,
  attachmentViewSchema,
  createAttachmentUploadSchema,
} from './dto/attachments.js';
import type { CreateAttachmentUploadDto } from './dto/attachments.js';

@ApiTags('Files')
@ApiBearerAuth('access-token')
@Controller('files')
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly attachments: FileAttachmentsService,
  ) {}

  @Post('upload')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'createUpload',
    summary: 'Create a presigned upload URL for a file',
  })
  @ApiResponse({
    status: 200,
    description: 'Presigned upload URL for the requested file.',
  })
  @ApiResponse({
    status: 400,
    type: ProblemDetailsDto,
    description: 'Unsupported content type or file size above the limit.',
  })
  @ApiResponse({
    status: 503,
    type: ProblemDetailsDto,
    description: 'Object storage backend is not reachable.',
  })
  @ApiResponse({
    status: 504,
    type: ProblemDetailsDto,
    description: 'Object storage backend timed out.',
  })
  @SerializeOptions({ schema: createFileUploadResponseSchema })
  async createUpload(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createFileUploadSchema }) dto: CreateFileUploadDto,
  ) {
    return await unwrapResult(
      this.filesService.createPresignedUpload(user.sub, dto),
    );
  }

  @Delete('object')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'deleteFileObject',
    summary: 'Delete one uploaded file object owned by the caller',
  })
  @ApiResponse({
    status: 204,
    description: 'Object deleted (or already absent).',
  })
  @ApiResponse({
    status: 404,
    type: ProblemDetailsDto,
    description:
      'Object key does not belong to the caller (RESOURCE_NOT_FOUND).',
  })
  @ApiResponse({
    status: 503,
    type: ProblemDetailsDto,
    description: 'Object storage backend is not reachable.',
  })
  @ApiResponse({
    status: 504,
    type: ProblemDetailsDto,
    description: 'Object storage backend timed out.',
  })
  async deleteObject(
    @CurrentUser() user: UserPayload,
    @Query({ schema: deleteObjectQuerySchema }) query: DeleteObjectQueryDto,
  ) {
    await unwrapResult(
      this.filesService.deleteOwnedObject(user.sub, query.objectKey),
    );
    return;
  }

  @Post('attachments')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'createAttachmentUpload',
    summary: 'Create a private image attachment upload',
  })
  @SerializeOptions({ schema: attachmentUploadResponseSchema })
  async createAttachmentUpload(
    @CurrentUser() user: UserPayload,
    @Body({ schema: createAttachmentUploadSchema })
    dto: CreateAttachmentUploadDto,
  ) {
    return await unwrapResult(this.attachments.createUpload(user.sub, dto));
  }

  @Post('attachments/:id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'completeAttachmentUpload',
    summary:
      'Verify the uploaded bytes and mark a private image attachment ready',
  })
  @SerializeOptions({ schema: attachmentViewSchema })
  async completeAttachmentUpload(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    return await unwrapResult(this.attachments.completeUpload(user.sub, id));
  }

  @Get('attachments/:id')
  @ApiOperation({
    operationId: 'getAttachment',
    summary: 'Resolve a private signed URL for a ready attachment',
  })
  @SerializeOptions({ schema: attachmentViewSchema })
  async getAttachment(
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    return await unwrapResult(this.attachments.getAttachment(user.sub, id));
  }
}

registerResponseSchema({
  path: '/api/v1/user/files/upload',
  method: 'post',
  componentName: 'CreateFileUploadResponse',
  schema: createFileUploadResponseSchema,
  description: 'Presigned upload URL for the requested file.',
});

registerResponseSchema({
  path: '/api/v1/user/files/attachments',
  method: 'post',
  componentName: 'CreateAttachmentUploadResponse',
  schema: attachmentUploadResponseSchema,
  description: 'Private attachment upload target.',
});

registerResponseSchema({
  path: '/api/v1/user/files/attachments/{id}/complete',
  method: 'post',
  componentName: 'AttachmentResponse',
  schema: attachmentViewSchema,
  description: 'Verified private attachment.',
});

registerResponseSchema({
  path: '/api/v1/user/files/attachments/{id}',
  method: 'get',
  componentName: 'AttachmentResponse',
  schema: attachmentViewSchema,
  description: 'Private attachment metadata and signed URL.',
});
