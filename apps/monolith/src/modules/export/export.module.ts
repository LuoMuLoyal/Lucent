/**
 * Report PDF generation and download module.
 *
 * Despite the historical name "export", this module does NOT export raw
 * user data (individual records, dose logs, etc.). It generates PDF reports
 * from aggregated dashboard data (via `ReportsService.getDashboard`) and
 * uploads them to object storage for download.
 *
 * Supported report kinds:
 * - `hospital` — campus hospital report (default)
 * - `monthly` — monthly summary report (forces 30-day range)
 * - `print` — print-friendly report
 *
 * GDPR/PIPL-style raw data portability export lives in the separate
 * `portability` module (individual records, dose logs, reminders, events,
 * profile and settings), not in this report-generation pipeline.
 *
 * (Architecture review #14 — naming boundary documented.)
 */
import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { StorageModule } from '../../common/index.js';
import { ExportController } from './adapters/http/export.controller.js';
import { ProcessExport } from './application/use_cases/process-export.js';
import { CreateDataExportRequest } from './application/use_cases/create-export-request.js';
import { PrismaObjectStorage } from './infrastructure/storage/object-storage.js';
import { BullmqExportQueue } from './adapters/queue/export-queue.js';
import { ObjectStorage } from './application/ports/object-storage.js';
import { ExportQueue } from './application/ports/export-queue.js';
import { ExportRequests } from './application/ports/export-requests.js';
import { PrismaExportRequests } from './infrastructure/persistence/export-requests.js';
import { ReportExportPdfService } from './infrastructure/pdf/report-pdf.js';
import { ReportPdf } from './application/ports/report-pdf.js';

@Module({
  imports: [AuthModule, ReportsModule, NotificationsModule, StorageModule],
  controllers: [ExportController],
  providers: [
    PrismaObjectStorage,
    { provide: ObjectStorage, useExisting: PrismaObjectStorage },
    PrismaExportRequests,
    { provide: ExportRequests, useExisting: PrismaExportRequests },
    ReportExportPdfService,
    // `ProcessExport` injects the port token, not the concrete class: without
    // this binding Nest reports `can't resolve ... ReportPdf at index [3]`.
    { provide: ReportPdf, useExisting: ReportExportPdfService },
    ProcessExport,
    BullmqExportQueue,
    { provide: ExportQueue, useExisting: BullmqExportQueue },
    CreateDataExportRequest,
  ],
})
export class ExportModule {}
