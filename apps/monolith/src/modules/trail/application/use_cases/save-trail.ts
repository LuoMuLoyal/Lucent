import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  normalizeTrailPoints,
  type TrailPointInput,
} from '../../domain/trail/trail.js';
import { Trails } from '../../domain/trail/trails.js';
import type { TrailView } from '../read_models/trail.js';
import { toTrailView } from '../read_models/trail.js';
import { trailValidationFailed } from '../services/domain-failures.js';
import { TrailRecordLink } from '../services/trail-record-link.js';

export interface SaveTrailInput {
  points: ReadonlyArray<TrailPointInput>;
}

/**
 * 保存（整体替换）某条活动记录的轨迹。
 *
 * 记录不存在/已删除/属于别人 → `RESOURCE_NOT_FOUND`（404）；存在但不是
 * activity → `VALIDATION_FAILED`（400）；点数组非法 → 400。
 */
@Injectable()
export class SaveTrail {
  constructor(
    private readonly trails: Trails,
    private readonly link: TrailRecordLink,
  ) {}

  execute(
    userId: string,
    recordId: string,
    input: SaveTrailInput,
  ): ResultAsync<TrailView, DomainFailure> {
    return this.link.requireActivityRecord(userId, recordId).andThen(() => {
      const normalized = normalizeTrailPoints(input.points);
      if (!normalized.ok) {
        return errAsync(trailValidationFailed());
      }
      return fromPromise(
        this.trails.upsert(userId, recordId, normalized.points),
        (error) =>
          mapUnknownToDependencyFailure(error, 'trail persistence failed'),
      ).map(toTrailView);
    });
  }
}
