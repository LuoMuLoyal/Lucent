import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RecordModule } from '../record/record.module.js';
import { TrailController } from './adapters/http/trail.controller.js';
import { TrailRecordLink } from './application/services/trail-record-link.js';
import { DeleteTrail } from './application/use_cases/delete-trail.js';
import { GetTrail } from './application/use_cases/get-trail.js';
import { ListTrails } from './application/use_cases/list-trails.js';
import { SaveTrail } from './application/use_cases/save-trail.js';
import { Trails } from './domain/trail/trails.js';
import { PrismaTrails } from './infrastructure/persistence/trails.js';

/**
 * 运动轨迹上下文：活动记录的 GPS 轨迹读写（ADR-0024 四层）。
 *
 * 记录归属/类型校验走 record 模块导出的 `DailyRecordReaderPort`（ADR-0009），
 * 所以本模块单向依赖 record，不形成循环。
 */
@Module({
  imports: [AuthModule, RecordModule],
  controllers: [TrailController],
  providers: [
    PrismaTrails,
    { provide: Trails, useExisting: PrismaTrails },
    TrailRecordLink,
    SaveTrail,
    GetTrail,
    DeleteTrail,
    ListTrails,
  ],
})
export class TrailModule {}
