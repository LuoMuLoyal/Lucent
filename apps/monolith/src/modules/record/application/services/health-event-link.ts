/**
 * 健康事件归属校验端口 → 应用层 Result 的适配。
 *
 * 端口本身已经返回 `ResultAsync`，这里只负责把可选的 `eventId` 归一成
 * 同一条 Result 通道，让用例内部保持不抛异常的形状。
 */
import { Injectable } from '@nestjs/common';
import {
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { HealthEventOwnership } from '../ports/health-events.js';

@Injectable()
export class HealthEventLink {
  constructor(private readonly ownership: HealthEventOwnership) {}

  /** `null` 表示不关联健康事件，直接成功。 */
  requireActive(
    userId: string,
    eventId: string | null,
  ): ResultAsync<undefined, DomainFailure> {
    if (eventId == null) {
      return okAsync(undefined);
    }

    return this.ownership.ensureActive(userId, eventId);
  }
}
