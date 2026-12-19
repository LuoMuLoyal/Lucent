import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { parseDateOnly } from '../../../../common/index.js';
import {
  TRAIL_DEFAULT_LIST_LIMIT,
  TRAIL_MAX_LIST_LIMIT,
  Trails,
} from '../../domain/trail/trails.js';
import type { TrailSummaryView } from '../read_models/trail.js';
import { toTrailSummaryView } from '../read_models/trail.js';
import { trailValidationFailed } from '../services/domain-failures.js';

export interface TrailListResult {
  items: TrailSummaryView[];
  total: number;
}

/**
 * 按记录日期范围列出本人的运动轨迹摘要。
 *
 * `limit` 超过上限按 `VALIDATION_FAILED` 处理（DTO 已先校验一次）；
 * 结果只含本人未删除的 activity 记录，总数为截断前数量。
 */
@Injectable()
export class ListTrails {
  constructor(private readonly trails: Trails) {}

  execute(
    userId: string,
    from: string,
    to: string,
    limit?: number,
  ): ResultAsync<TrailListResult, DomainFailure> {
    const limitValue = limit ?? TRAIL_DEFAULT_LIST_LIMIT;
    if (
      !Number.isInteger(limitValue) ||
      limitValue < 1 ||
      limitValue > TRAIL_MAX_LIST_LIMIT
    ) {
      return errAsync(trailValidationFailed());
    }
    if (from > to) {
      return errAsync(trailValidationFailed());
    }
    const fromDate = parseDateOnly(from);
    const toDate = parseDateOnly(to);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      return errAsync(trailValidationFailed());
    }
    return fromPromise(
      this.trails.listByDateRange({
        userId,
        from: fromDate,
        to: toDate,
        limit: limitValue,
      }),
      (error) => mapUnknownToDependencyFailure(error, 'trail list failed'),
    ).map((result) => ({
      items: result.items.map(toTrailSummaryView),
      total: result.total,
    }));
  }
}
