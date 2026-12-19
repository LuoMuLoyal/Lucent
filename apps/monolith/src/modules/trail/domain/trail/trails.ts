/**
 * 运动轨迹仓储端口（`Trail` 聚合端口）。
 *
 * 轨迹只属于本人：所有方法都带 `userId` 约束；按记录读写时上层已经通过
 * record 模块的 reader port 校验过记录归属，这里再做一层 `userId` 过滤作为
 * 纵深防御。
 */
import type { TrailPoint } from './trail.js';

/** 一条活动记录对应的完整轨迹（读侧形状）。 */
export interface TrailData {
  recordId: string;
  points: TrailPoint[];
  pointCount: number;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 日期范围列表里的轨迹摘要（不含点数组，避免一次返回过多数据）。 */
export interface TrailSummary {
  recordId: string;
  /** 关联活动记录的 occurredAt（UTC 日界线上的日期）。 */
  occurredAt: Date;
  pointCount: number;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TrailRangeQuery {
  userId: string;
  /** 包含下界（记录日期）。 */
  from: Date;
  /** 包含上界（记录日期）。 */
  to: Date;
  limit: number;
}

export interface TrailRangeResult {
  items: TrailSummary[];
  total: number;
}

export const TRAIL_DEFAULT_LIST_LIMIT = 20;
export const TRAIL_MAX_LIST_LIMIT = 50;

export abstract class Trails {
  /** 整体替换该活动记录的轨迹（不存在则创建，已存在则覆盖）。 */
  abstract upsert(
    userId: string,
    recordId: string,
    points: TrailPoint[],
  ): Promise<TrailData>;

  /** 按活动记录读本人轨迹；不存在或不属于本人时返回 `null`。 */
  abstract findByRecord(
    userId: string,
    recordId: string,
  ): Promise<TrailData | null>;

  /** 删除该活动记录的轨迹（不存在时静默成功）。 */
  abstract deleteByRecord(userId: string, recordId: string): Promise<void>;

  /**
   * 按记录日期范围列出本人的运动轨迹摘要。
   * 只包含未软删除的活动记录；结果受 `limit` 限制，`total` 是截断前总数。
   */
  abstract listByDateRange(query: TrailRangeQuery): Promise<TrailRangeResult>;
}
