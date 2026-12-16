import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { StorageModule } from '../../common/index.js';
import { FilesController } from './adapters/http/files.controller.js';
import { FilesService } from './application/use_cases/create-upload.js';
import { FileAttachmentsService } from './application/use_cases/attachments.js';
import { FileAttachmentRepository } from './application/ports/attachments.js';
import { PrismaFileAttachments } from './infrastructure/persistence/attachments.js';

@Module({
  imports: [AuthModule, StorageModule],
  controllers: [FilesController],
  providers: [
    FilesService,
    PrismaFileAttachments,
    { provide: FileAttachmentRepository, useExisting: PrismaFileAttachments },
    FileAttachmentsService,
  ],
  exports: [FileAttachmentsService],
})
export class FilesModule {}
