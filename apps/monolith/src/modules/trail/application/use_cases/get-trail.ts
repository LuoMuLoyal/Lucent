import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Trails } from '../../domain/trail/trails.js';
import type { TrailView } from '../read_models/trail.js';
import { toTrailView } from '../read_models/trail.js';
import { trailRecordNotFound } from '../services/domain-failures.js';
import { TrailRecordLink } from '../services/trail-record-link.js';

/** 读取某条活动记录的轨迹；记录不存在/跨用户/无轨迹都返回 `RESOURCE_NOT_FOUND`。 */
@Injectable()
export class GetTrail {
  constructor(
    private readonly trails: Trails,
    private readonly link: TrailRecordLink,
  ) {}

  execute(
    userId: string,
    recordId: string,
  ): ResultAsync<TrailView, DomainFailure> {
    return this.link
      .requireActivityRecord(userId, recordId)
      .andThen(() =>
        fromPromise(this.trails.findByRecord(userId, recordId), (error) =>
          mapUnknownToDependencyFailure(error, 'trail read failed'),
        ),
      )
      .andThen((trail) =>
        trail == null
          ? errAsync(trailRecordNotFound())
          : okAsync(toTrailView(trail)),
      );
  }
}
