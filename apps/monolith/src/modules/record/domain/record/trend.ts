/**
 * 日报记录范围趋势聚合（迷你趋势卡片的服务端读模型）。
 *
 * 纯领域计算：不依赖框架、时间以 UTC 日界处理（与 `occurredAt` 的
 * `@db.Date` 列同源）。口径与客户端 Wave 1 完全一致：
 *
 * - 窗口：以锚点日期结尾，周=7 天、月=30 天；同时计算紧邻的上一等长窗口。
 * - 空档：未记录天 `recorded=false`、`value=null`，绝不补 0。
 * - 饮水：只汇总 `unit=ml` 且可解析为非负有限数的 `value` 之和；当天只有
 *   cup/times 等非 ml 记录时仍计为已记录，但 `value=null`（不臆造换算）。
 * - 睡眠：累加 `payload.durationMinutes` 换算小时；无结构化时长时回退到
 *   可解析的非负 `value`（小时）。
 * - 其余 kind：按当天的记录条数聚合。
 * - 均值只取有数值的已记录天；`delta = mean - previousMean`，任一窗口没有
 *   可均值的天则为 `null`。
 */
import type { RecordKind } from './record-kind.js';

const MINUTES_PER_HOUR = 60;
const DATE_ONLY_LENGTH = 10;

export const RECORD_TREND_PERIODS = ['week', 'month'] as const;
export type RecordTrendPeriod = (typeof RECORD_TREND_PERIODS)[number];

export const RECORD_TREND_PERIOD_DAYS: Readonly<
  Record<RecordTrendPeriod, number>
> = {
  week: 7,
  month: 30,
};

/**
 * 对外返回的类别顺序。与客户端既有类别顺序保持一致，避免前端切换数据源
 * 后默认选中的类别发生变化。
 */
export const RECORD_TREND_KINDS: readonly RecordKind[] = [
  'symptom',
  'water',
  'meal',
  'sleep',
  'mood',
  'note',
  'vital',
  'activity',
];

/** 查询层需要的最小行投影。 */
export interface RecordTrendSourceRow {
  kind: RecordKind;
  occurredAt: Date;
  value: string | null;
  unit: string | null;
  payload: unknown;
}

export interface RecordTrendPoint {
  /** `YYYY-MM-DD`。 */
  date: string;
  recorded: boolean;
  value: number | null;
}

export interface RecordTrendAggregate {
  kind: RecordKind;
  points: RecordTrendPoint[];
  recordedDays: number;
  mean: number | null;
  previousMean: number | null;
  delta: number | null;
}

export interface RecordTrendWindow {
  start: Date;
  end: Date;
  previousStart: Date;
  previousEnd: Date;
}

export interface RecordTrendReport {
  period: RecordTrendPeriod;
  windowStart: string;
  windowEnd: string;
  previousWindowStart: string;
  previousWindowEnd: string;
  aggregates: RecordTrendAggregate[];
}

/** 计算当前窗口与上一等长窗口（均为 UTC 日界、闭区间）。 */
export function resolveRecordTrendWindow(
  anchor: Date,
  period: RecordTrendPeriod,
): RecordTrendWindow {
  const days = RECORD_TREND_PERIOD_DAYS[period];
  const end = dateOnlyUtc(anchor);
  const start = addDaysUtc(end, -(days - 1));
  const previousEnd = addDaysUtc(start, -1);
  const previousStart = addDaysUtc(previousEnd, -(days - 1));
  return { start, end, previousStart, previousEnd };
}

/** 把查询行聚合成一个窗口报告。 */
export function buildRecordTrendReport(
  rows: readonly RecordTrendSourceRow[],
  anchor: Date,
  period: RecordTrendPeriod,
): RecordTrendReport {
  const window = resolveRecordTrendWindow(anchor, period);
  const rowsByDate = new Map<string, RecordTrendSourceRow[]>();
  for (const row of rows) {
    const key = formatDateUtc(row.occurredAt);
    const bucket = rowsByDate.get(key);
    if (bucket == null) {
      rowsByDate.set(key, [row]);
    } else {
      bucket.push(row);
    }
  }

  const aggregates = RECORD_TREND_KINDS.map((kind) =>
    aggregateKind(kind, window, rowsByDate),
  );

  return {
    period,
    windowStart: formatDateUtc(window.start),
    windowEnd: formatDateUtc(window.end),
    previousWindowStart: formatDateUtc(window.previousStart),
    previousWindowEnd: formatDateUtc(window.previousEnd),
    aggregates,
  };
}

function aggregateKind(
  kind: RecordKind,
  window: RecordTrendWindow,
  rowsByDate: ReadonlyMap<string, readonly RecordTrendSourceRow[]>,
): RecordTrendAggregate {
  const points: RecordTrendPoint[] = [];
  for (const date of datesBetween(window.start, window.end)) {
    const key = formatDateUtc(date);
    const matching = matchingKind(rowsByDate.get(key) ?? [], kind);
    const daily = aggregateDay(kind, matching);
    points.push({ date: key, recorded: daily.recorded, value: daily.value });
  }

  const currentValues: number[] = [];
  for (const point of points) {
    if (point.value != null) currentValues.push(point.value);
  }
  const previousValues: number[] = [];
  for (const date of datesBetween(window.previousStart, window.previousEnd)) {
    const key = formatDateUtc(date);
    const matching = matchingKind(rowsByDate.get(key) ?? [], kind);
    const daily = aggregateDay(kind, matching);
    if (daily.value != null) previousValues.push(daily.value);
  }

  const mean = meanOf(currentValues);
  const previousMean = meanOf(previousValues);
  return {
    kind,
    points,
    recordedDays: points.filter((point) => point.recorded).length,
    mean,
    previousMean,
    delta: mean != null && previousMean != null ? mean - previousMean : null,
  };
}

function matchingKind(
  rows: readonly RecordTrendSourceRow[],
  kind: RecordKind,
): RecordTrendSourceRow[] {
  return rows.filter((row) => row.kind === kind);
}

function aggregateDay(
  kind: RecordKind,
  rows: readonly RecordTrendSourceRow[],
): { recorded: boolean; value: number | null } {
  if (rows.length === 0) return { recorded: false, value: null };
  switch (kind) {
    case 'water':
      return { recorded: true, value: waterMl(rows) };
    case 'sleep':
      return { recorded: true, value: sleepHours(rows) };
    case 'meal':
    case 'vital':
    case 'mood':
    case 'symptom':
    case 'activity':
    case 'note':
      return { recorded: true, value: rows.length };
  }
}

/** 只汇总 ml 单位的水量；没有可用的 ml 记录时返回 null。 */
function waterMl(rows: readonly RecordTrendSourceRow[]): number | null {
  let found = false;
  let total = 0;
  for (const row of rows) {
    if (row.unit?.trim().toLowerCase() !== 'ml') continue;
    const value = parseNonNegativeNumber(row.value);
    if (value == null) continue;
    found = true;
    total += value;
  }
  return found ? total : null;
}

/**
 * 结构化睡眠时长（分钟）换算小时；没有正时长时回退到数字 `value`（小时）。
 */
function sleepHours(rows: readonly RecordTrendSourceRow[]): number | null {
  let foundMinutes = false;
  let minutes = 0;
  for (const row of rows) {
    const payload = asPlainRecord(row.payload);
    const duration = payload?.['durationMinutes'];
    if (
      typeof duration !== 'number' ||
      !Number.isFinite(duration) ||
      duration <= 0
    ) {
      continue;
    }
    foundMinutes = true;
    minutes += duration;
  }
  if (foundMinutes) return minutes / MINUTES_PER_HOUR;

  for (const row of rows) {
    const value = parseNonNegativeNumber(row.value);
    if (value != null) return value;
  }
  return null;
}

function parseNonNegativeNumber(raw: string | null): number | null {
  const trimmed = raw?.trim() ?? '';
  if (trimmed.length === 0) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function asPlainRecord(raw: unknown): Record<string, unknown> | null {
  return raw != null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function dateOnlyUtc(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function addDaysUtc(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function datesBetween(start: Date, end: Date): Date[] {
  const dates: Date[] = [];
  let cursor = dateOnlyUtc(start);
  const last = dateOnlyUtc(end);
  while (cursor.getTime() <= last.getTime()) {
    dates.push(cursor);
    cursor = addDaysUtc(cursor, 1);
  }
  return dates;
}

function formatDateUtc(date: Date): string {
  return date.toISOString().slice(0, DATE_ONLY_LENGTH);
}
