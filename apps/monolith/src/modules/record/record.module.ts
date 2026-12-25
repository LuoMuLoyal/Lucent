import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LlmCommonModule, StorageModule } from '../../common/index.js';
import { LlmRuntimeModule } from '../../llm-runtime/llm-runtime.module.js';
import { PrismaModule } from '../../prisma/index.js';
import { EventsModule } from '../events/events.module.js';
import { MealModule } from '../meal/meal.module.js';
import { RecordController } from './adapters/http/record.controller.js';
import { DailyRecordImageUploadService } from './adapters/http/image-upload.service.js';
import { SymptomCatalogService } from './adapters/http/symptom-catalog.service.js';
import {
  CandidateCopyPort,
  CandidateGenerator,
} from './application/ports/candidate-generator.js';
import { DailyRecordExportReaderPort } from './application/ports/records-export.js';
import { DailyRecordReaderPort } from './application/ports/records-query.js';
import { DailyRecordCandidatesCopyService } from './application/services/candidate-copy.js';
import { EventLink } from './application/services/event-link.js';
import { EventOwnership } from './application/ports/events.js';
import { RecordChangeEvents } from './application/ports/record-change-events.js';
import { OutboxRecordChangeEvents } from './infrastructure/messaging/record-change-events.js';
import { EventOwnershipAdapter } from './infrastructure/acl/event-ownership.js';
import { RecordOwnership } from './application/services/record-ownership.js';
import { RecordWriteEffects } from './application/services/record-write-effects.js';
import { RecordsService } from './application/services/records-facade.service.js';
import { CreateRecord } from './application/use_cases/create-record.js';
import { DeleteRecord } from './application/use_cases/delete-record.js';
import { DailyRecordCandidatesService } from './application/use_cases/generate-candidates.js';
import { GetRecord } from './application/use_cases/get-record.js';
import { GetSummary } from './application/use_cases/get-summary.js';
import { GetTrends } from './application/use_cases/get-trends.js';
import { ListRecords } from './application/use_cases/list-records.js';
import { UpdateRecord } from './application/use_cases/update-record.js';
import { Records } from './domain/record/records.js';
import { BoundCandidateGenerator } from './infrastructure/llm/candidate-generator-binding.js';
import { DailyRecordCandidatesGeneratorService } from './infrastructure/llm/candidate-generator.js';
import { PrismaRecordQueries } from './infrastructure/persistence/record-queries.js';
import { PrismaRecords } from './infrastructure/persistence/records.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    LlmRuntimeModule,
    StorageModule,
    LlmCommonModule,
    EventsModule,
    MealModule,
  ],
  controllers: [RecordController],
  providers: [
    PrismaRecords,
    { provide: Records, useExisting: PrismaRecords },
    PrismaRecordQueries,
    { provide: DailyRecordReaderPort, useExisting: PrismaRecordQueries },
    { provide: DailyRecordExportReaderPort, useExisting: PrismaRecordQueries },

    DailyRecordCandidatesGeneratorService,
    DailyRecordCandidatesCopyService,
    BoundCandidateGenerator,
    {
      provide: CandidateGenerator,
      useExisting: BoundCandidateGenerator,
    },
    {
      provide: CandidateCopyPort,
      useExisting: DailyRecordCandidatesCopyService,
    },

    OutboxRecordChangeEvents,
    { provide: RecordChangeEvents, useExisting: OutboxRecordChangeEvents },
    EventOwnershipAdapter,
    { provide: EventOwnership, useExisting: EventOwnershipAdapter },
    EventLink,
    RecordOwnership,
    RecordWriteEffects,
    CreateRecord,
    UpdateRecord,
    DeleteRecord,
    GetRecord,
    GetSummary,
    GetTrends,
    ListRecords,
    DailyRecordCandidatesService,
    RecordsService,
    SymptomCatalogService,
    DailyRecordImageUploadService,
  ],
  exports: [
    DailyRecordReaderPort,
    DailyRecordExportReaderPort,
    RecordsService,
    DailyRecordCandidatesService,
  ],
})
export class RecordModule {}
