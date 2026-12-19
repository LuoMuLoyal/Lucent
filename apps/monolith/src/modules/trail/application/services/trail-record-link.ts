import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  DailyRecordReaderPort,
  type DailyRecordSummaryFact,
} from '../../../record/index.js';
import {
  trailRecordNotFound,
  trailValidationFailed,
} from './domain-failures.js';

/**
 * 轨迹与活动记录的关联校验：走 record 模块导出的 reader port（ADR-0009）。
 *
 * - 记录不存在 / 已软删除 / 属于别人 → `RESOURCE_NOT_FOUND`（404）；
 * - 记录存在但不是 `activity` → `VALIDATION_FAILED`（400）。
 */
@Injectable()
export class TrailRecordLink {
  constructor(private readonly records: DailyRecordReaderPort) {}

  requireActivityRecord(
    userId: string,
    recordId: string,
  ): ResultAsync<DailyRecordSummaryFact, DomainFailure> {
    return fromPromise(this.records.findById(userId, recordId), (error) =>
      mapUnknownToDependencyFailure(error, 'trail record lookup failed'),
    ).andThen((record) => {
      if (record == null) {
        return errAsync(trailRecordNotFound());
      }
      if (record.kind !== 'activity') {
        return errAsync(trailValidationFailed());
      }
      return okAsync(record);
    });
  }
}
