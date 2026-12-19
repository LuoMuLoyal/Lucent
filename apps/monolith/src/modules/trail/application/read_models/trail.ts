import { formatDateOnly } from '../../../../common/index.js';
import type { TrailPoint } from '../../domain/trail/trail.js';
import type { TrailData, TrailSummary } from '../../domain/trail/trails.js';

/** 单条记录轨迹的 wire 形状（与 `dto/trail.ts` 对齐）。 */
export interface TrailView {
  recordId: string;
  points: Array<{
    lat: number;
    lng: number;
    timestamp: string;
    altitudeM: number | null;
    speedMps: number | null;
  }>;
  pointCount: number;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 日期范围列表里的轨迹摘要。 */
export interface TrailSummaryView {
  recordId: string;
  occurredAt: string;
  pointCount: number;
  startedAt: string | null;
  endedAt: string | null;
  updatedAt: string;
}

function pointsForWire(points: TrailPoint[]) {
  return points.map((point) => ({
    lat: point.lat,
    lng: point.lng,
    timestamp: point.timestamp,
    altitudeM: point.altitudeM,
    speedMps: point.speedMps,
  }));
}

export function toTrailView(data: TrailData): TrailView {
  return {
    recordId: data.recordId,
    points: pointsForWire(data.points),
    pointCount: data.pointCount,
    startedAt: data.startedAt?.toISOString() ?? null,
    endedAt: data.endedAt?.toISOString() ?? null,
    createdAt: data.createdAt.toISOString(),
    updatedAt: data.updatedAt.toISOString(),
  };
}

export function toTrailSummaryView(summary: TrailSummary): TrailSummaryView {
  return {
    recordId: summary.recordId,
    occurredAt: formatDateOnly(summary.occurredAt),
    pointCount: summary.pointCount,
    startedAt: summary.startedAt?.toISOString() ?? null,
    endedAt: summary.endedAt?.toISOString() ?? null,
    updatedAt: summary.updatedAt.toISOString(),
  };
}
