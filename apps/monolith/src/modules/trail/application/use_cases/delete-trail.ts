import { Injectable } from '@nestjs/common';
import {
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Trails } from '../../domain/trail/trails.js';
import { TrailRecordLink } from '../services/trail-record-link.js';

/**
 * 删除某条活动记录的轨迹（幂等：记录属于本人且无轨迹时也成功）。
 * 记录不存在/跨用户仍返回 404，避免探测存在性。
 */
@Injectable()
export class DeleteTrail {
  constructor(
    private readonly trails: Trails,
    private readonly link: TrailRecordLink,
  ) {}

  execute(userId: string, recordId: string): ResultAsync<void, DomainFailure> {
    return this.link
      .requireActivityRecord(userId, recordId)
      .andThen(() =>
        fromPromise(this.trails.deleteByRecord(userId, recordId), (error) =>
          mapUnknownToDependencyFailure(error, 'trail delete failed'),
        ),
      )
      .map(() => undefined);
  }
}
