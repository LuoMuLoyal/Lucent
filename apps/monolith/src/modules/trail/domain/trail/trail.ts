/**
 * 运动轨迹值对象与规范化规则。
 *
 * 轨迹点数组很大，不能塞进通用记录 `payload` JSONB；它们作为活动记录的附属
 * 资源独立存储（Prisma `Trail`，表 `trails`，一对一到记录）。
 *
 * 校验边界（与 HTTP DTO 同语义）：
 * - 至少 1 个、至多 `TRAIL_MAX_POINTS` 个点；
 * - 纬度 [-90, 90]、经度 [-180, 180]；
 * - 时间戳为可解析的 ISO 8601 时间，按非递减顺序排列；
 * - 可选海拔（米）与速度（米/秒）合法，缺失或非法由上层拒绝，不会被伪造为 0；
 * - 归一化时把时间戳统一为 UTC ISO，缺失的可选字段补 `null`。
 */

export const TRAIL_MAX_POINTS = 5000;
export const TRAIL_MIN_LAT = -90;
export const TRAIL_MAX_LAT = 90;
export const TRAIL_MIN_LNG = -180;
export const TRAIL_MAX_LNG = 180;
export const TRAIL_MIN_ALTITUDE_M = -1000;
export const TRAIL_MAX_ALTITUDE_M = 10000;
export const TRAIL_MIN_SPEED_MPS = 0;
export const TRAIL_MAX_SPEED_MPS = 200;

export interface TrailPoint {
  lat: number;
  lng: number;
  /** ISO 8601 UTC 时间戳。 */
  timestamp: string;
  altitudeM: number | null;
  speedMps: number | null;
}

export interface TrailPointInput {
  lat?: unknown;
  lng?: unknown;
  timestamp?: unknown;
  altitudeM?: unknown;
  speedMps?: unknown;
}

export type TrailProblem =
  | 'trail-points-required'
  | 'trail-points-empty'
  | 'trail-points-too-many'
  | 'trail-point-invalid'
  | 'trail-point-order-invalid';

export type TrailNormalization =
  { ok: true; points: TrailPoint[] } | { ok: false; problem: TrailProblem };

function asPlainRecord(raw: unknown): Record<string, unknown> | null {
  return raw != null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function finiteInRange(
  value: unknown,
  min: number,
  max: number,
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return value >= min && value <= max ? value : null;
}

function optionalFiniteInRange(
  value: unknown,
  min: number,
  max: number,
): { ok: true; value: number | null } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  const parsed = finiteInRange(value, min, max);
  return parsed == null ? { ok: false } : { ok: true, value: parsed };
}

function parseTimestamp(value: unknown): Date | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 校验并归一化轨迹点数组。
 *
 * 非数组、空数组、超上限、任意点形状/范围/顺序非法都返回具体 problem；
 * 调用方把它映射成 `VALIDATION_FAILED`，不抛异常。
 */
export function normalizeTrailPoints(raw: unknown): TrailNormalization {
  if (!Array.isArray(raw)) {
    return { ok: false, problem: 'trail-points-required' };
  }
  if (raw.length === 0) {
    return { ok: false, problem: 'trail-points-empty' };
  }
  if (raw.length > TRAIL_MAX_POINTS) {
    return { ok: false, problem: 'trail-points-too-many' };
  }

  const points: TrailPoint[] = [];
  let previousTime = Number.NEGATIVE_INFINITY;
  for (const item of raw) {
    const record = asPlainRecord(item);
    if (record == null) {
      return { ok: false, problem: 'trail-point-invalid' };
    }
    const lat = finiteInRange(record['lat'], TRAIL_MIN_LAT, TRAIL_MAX_LAT);
    const lng = finiteInRange(record['lng'], TRAIL_MIN_LNG, TRAIL_MAX_LNG);
    const timestamp = parseTimestamp(record['timestamp']);
    if (lat == null || lng == null || timestamp == null) {
      return { ok: false, problem: 'trail-point-invalid' };
    }
    const altitude = optionalFiniteInRange(
      record['altitudeM'],
      TRAIL_MIN_ALTITUDE_M,
      TRAIL_MAX_ALTITUDE_M,
    );
    const speed = optionalFiniteInRange(
      record['speedMps'],
      TRAIL_MIN_SPEED_MPS,
      TRAIL_MAX_SPEED_MPS,
    );
    if (!altitude.ok || !speed.ok) {
      return { ok: false, problem: 'trail-point-invalid' };
    }
    const time = timestamp.getTime();
    if (time < previousTime) {
      return { ok: false, problem: 'trail-point-order-invalid' };
    }
    previousTime = time;
    points.push({
      lat,
      lng,
      timestamp: timestamp.toISOString(),
      altitudeM: altitude.value,
      speedMps: speed.value,
    });
  }
  return { ok: true, points };
}
