/**
 * 情绪记录的规范评分解析（1–5 档）。
 *
 * 结构化的真相只有两处：快捷/手动录入写入的 `payload.moodLevel` /
 * `payload.moodLabel`，以及旧记录可能带有的数字 `value`。标题是展示文案，
 * 不做关键词猜测——「不好」「define」这类文本曾让读路径给出错误评分，
 * 无效输入必须返回 `null`（视为未知），由调用方排除或标记未观测。
 */

/** 情绪量表下限（最差）。 */
export const MOOD_SCORE_MIN = 1;

/** 情绪量表上限（最好）。 */
export const MOOD_SCORE_MAX = 5;

const MOOD_LABEL_SCORES: Readonly<Record<string, number>> = {
  great: 5,
  good: 4,
  okay: 3,
  bad: 2,
  terrible: 1,
};

const MOOD_SCORE_LABELS: Readonly<Record<number, string>> = {
  5: 'great',
  4: 'good',
  3: 'okay',
  2: 'bad',
  1: 'terrible',
};

export type MoodLabel = 'great' | 'good' | 'okay' | 'bad' | 'terrible';

/** 从 1–5 档位得到规范标签；越界或非整数返回 `null`。 */
export function moodLabelForScore(score: number): MoodLabel | null {
  if (!Number.isInteger(score)) {
    return null;
  }
  const label = MOOD_SCORE_LABELS[score];
  return label == null ? null : (label as MoodLabel);
}

function asPlainRecord(raw: unknown): Record<string, unknown> | null {
  return raw != null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function parseScaleNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) &&
      raw >= MOOD_SCORE_MIN &&
      raw <= MOOD_SCORE_MAX
      ? raw
      : null;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.trim());
    return Number.isFinite(parsed) &&
      parsed >= MOOD_SCORE_MIN &&
      parsed <= MOOD_SCORE_MAX
      ? parsed
      : null;
  }
  return null;
}

/**
 * 解析情绪记录的 1–5 分。
 *
 * 顺序：`payload.moodLevel` → `payload.moodLabel` → 数字 `value`。
 * 不读取 `title`；任何缺失或非法值都返回 `null`。
 */
export function parseMoodScore(input: {
  value: string | null;
  payload: unknown;
}): number | null {
  const payload = asPlainRecord(input.payload);
  if (payload != null) {
    const level = parseScaleNumber(payload['moodLevel']);
    if (level != null) {
      return level;
    }
    const label = payload['moodLabel'];
    if (typeof label === 'string') {
      const mapped = MOOD_LABEL_SCORES[label.trim().toLowerCase()];
      if (mapped != null) {
        return mapped;
      }
    }
  }
  return parseScaleNumber(input.value);
}
