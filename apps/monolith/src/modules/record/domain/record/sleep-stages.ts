/**
 * 睡眠分期区间（值对象 + 手写校验）。
 *
 * 分期图只认封闭词表 `awake | rem | light | deep`；区间必须按时间升序、
 * 互不重叠、起止合法。旧睡眠记录没有 `sleepStages` 键——读取方按「未知」
 * 处理，不生成任何假分期。
 *
 * 领域层不 import zod：这里的手写判定与 HTTP 输入描述同语义。
 */

export const SLEEP_STAGES = ['awake', 'rem', 'light', 'deep'] as const;

export type SleepStage = (typeof SLEEP_STAGES)[number];

const SLEEP_STAGE_SET: ReadonlySet<string> = new Set(SLEEP_STAGES);

/** 单条睡眠记录允许的分期区间上限（防止 payload 无界增长）。 */
export const SLEEP_STAGES_MAX_COUNT = 200;

export interface SleepStageInterval {
  stage: SleepStage;
  /** ISO 8601 时间戳。 */
  startAt: string;
  /** ISO 8601 时间戳，必须晚于 `startAt`。 */
  endAt: string;
}

type PlainRecord = Record<string, unknown>;

function asPlainRecord(raw: unknown): PlainRecord | null {
  return raw != null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as PlainRecord)
    : null;
}

function parseTimestamp(raw: unknown): Date | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 校验分期数组：词表、起止合法性、结束晚于开始、按时间升序且不重叠、
 * 条数不超过上限。可选 `bounds` 用来要求区间落在整段睡眠起止内。
 */
export function isValidSleepStages(
  raw: unknown,
  bounds?: { startedAt: Date; endedAt: Date },
): raw is SleepStageInterval[] {
  if (!Array.isArray(raw)) {
    return false;
  }
  if (raw.length > SLEEP_STAGES_MAX_COUNT) {
    return false;
  }

  let previousEnd: Date | null = null;
  for (const item of raw) {
    const record = asPlainRecord(item);
    if (record == null) {
      return false;
    }
    const stage = record['stage'];
    if (typeof stage !== 'string' || !SLEEP_STAGE_SET.has(stage)) {
      return false;
    }
    const start = parseTimestamp(record['startAt']);
    const end = parseTimestamp(record['endAt']);
    if (start == null || end == null || end.getTime() <= start.getTime()) {
      return false;
    }
    if (previousEnd != null && start.getTime() < previousEnd.getTime()) {
      return false;
    }
    if (
      bounds != null &&
      (start.getTime() < bounds.startedAt.getTime() ||
        end.getTime() > bounds.endedAt.getTime())
    ) {
      return false;
    }
    previousEnd = end;
  }
  return true;
}

/**
 * 从睡眠记录 payload 读取分期区间。
 *
 * 返回 `null` 表示「未知」：记录没有分期、或分期数据损坏（坏数据降级）。
 * 合法时返回按时间顺序的纯对象数组，不修改入参。
 */
export function parseSleepStages(
  payload: unknown,
): SleepStageInterval[] | null {
  const record = asPlainRecord(payload);
  if (record == null) {
    return null;
  }
  const stages = record['sleepStages'];
  if (stages === undefined || stages === null) {
    return null;
  }
  const startedAt = parseTimestamp(record['startedAt']);
  const endedAt = parseTimestamp(record['endedAt']);
  const bounds =
    startedAt != null &&
    endedAt != null &&
    endedAt.getTime() > startedAt.getTime()
      ? { startedAt, endedAt }
      : undefined;
  if (!isValidSleepStages(stages, bounds)) {
    return null;
  }
  return stages.map((item) => ({
    stage: item.stage,
    startAt: item.startAt,
    endAt: item.endAt,
  }));
}
