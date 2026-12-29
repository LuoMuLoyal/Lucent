import type { RecordKind } from '../../../../../../common/contracts/prisma.js';
import type { AssistantReadConfidence } from '../../../../application/ports/assistant.js';

// ---------------------------------------------------------------------------
// Numerical constants
// ---------------------------------------------------------------------------

/** Default lookback range for assistant date-range reads. */
export const DEFAULT_RANGE_DAYS = 7;

/** Hard cap for assistant date-range reads to avoid oversized context windows. */
export const MAX_RANGE_DAYS = 14;

/**
 * Default / maximum lookback window (days, inclusive of today) for the meal
 * analysis digest. The window is chosen by the model through the tool's `days`
 * argument; the server caps it at {@link MAX_MEAL_DIGEST_DAYS} — a digest is a
 * narrative aid, not a data export, so a wider window buys nothing but tokens.
 */
export const DEFAULT_MEAL_DIGEST_DAYS = 7;
export const MAX_MEAL_DIGEST_DAYS = 15;

/** Default / maximum number of analyzed meals returned by the meal digest. */
export const DEFAULT_MEAL_DIGEST_LIMIT = 20;
export const MAX_MEAL_DIGEST_LIMIT = 20;

/** Default number of recent user messages kept in the assistant prompt context. */
export const DEFAULT_HISTORY_LIMIT = 10;

/** Default offset for proposal target dates (0 = today). */
export const DEFAULT_PROPOSAL_DATE_OFFSET_DAYS = 0;

/** Time-to-live for cached assistant proposals before they expire. */
export const PROPOSAL_TTL_MINUTES = 15;

/** Default / maximum page size for the DrugBank passage vector retrieval tool. */
export const ASSISTANT_VECTOR_DEFAULT_LIMIT = 4;
export const ASSISTANT_VECTOR_MAX_LIMIT = 8;

/** Maximum number of recent conversations returned by the assistant conversation list. */
export const RECENT_CONVERSATION_LIMIT = 20;

/** Maximum compact text length before truncation in assistant tool outputs. */
export const MAX_COMPACT_LENGTH = 48;

/**
 * Code baseline for the tool-execution loop cap.
 *
 * Runtime key ASSISTANT_MAX_TOOL_LOOPS (default 8) overrides it. The baseline is
 * what unit tests and a snapshot-less build see; 3 was too small once one loop
 * serves every domain — read a record, look up a drug, then check the meal digest
 * already spends three rounds before any answer is written.
 */
export const MAX_TOOL_LOOPS = 8;

/**
 * Daily record kinds the assistant write path can create (F-16). Mirrors the
 * union of `AssistantCreateDailyRecordProposalPayload.draft.kind`: the
 * candidate generator may emit exactly these kinds, and the server-side write
 * path (`RecordKind` enum) accepts them. Any candidate kind outside this
 * list is rejected at generation time instead of being silently downgraded.
 */
export const ASSISTANT_CREATE_RECORD_KINDS = [
  'water',
  'meal',
  'symptom',
  'note',
  'sleep',
  'vital',
  'activity',
] as const;

/** Per-tool execution timeout before a tool result is replaced with a timeout envelope (F-6). */
export const TOOL_EXECUTION_TIMEOUT_MS = 20_000;

/**
 * `reason_ontology` 的执行超时。
 *
 * 20s 的通用预算不够：这条链路里有一轮 LLM 生成（模型超时本身就有 10s）加最多
 * 两次纠错重试，每次重试又是一轮生成 + 一次 sidecar 往返。超时预算必须大于
 * 重试回路的最坏情形，否则"正常重试"会被工具层判死，重试回路等于不存在。
 * 上限仍由工具自身的时间预算（`SEMANTICA_REASONING_BUDGET_MS`）兜住。
 */
export const ONTOLOGY_TOOL_EXECUTION_TIMEOUT_MS = 45_000;

/**
 * `query_hypergraph` 的执行超时。
 *
 * 这条链路**没有**生成重试回路：语句由模型自己写（宽模式），一次调用只有一次
 * gRPC 往返。预算只需大于客户端的 `HYPERGRAPH_TIMEOUT_MS`（默认 25s），否则
 * 工具层会先判死，而客户端还没来得及把它翻译成 `timeout` 类别的信封——那正是
 * `search_cn_knowledge` 上踩过的同一个坑。
 */
export const HYPERGRAPH_TOOL_EXECUTION_TIMEOUT_MS = 30_000;

/**
 * `search_cn_knowledge` 的执行超时。
 *
 * 通用 20s 预算按 `naive`（纯向量检索，实测 352ms）定的；图模式
 * （`local`/`global`/`hybrid`/`mix`）每次查询都要现调 LLM 做关键词抽取再遍历图，
 * 实测 16–29 秒——20s 会被打成超时，工具等于不可用
 * （`lightrag-eval/results/mode-comparison.md` line 132-134 的原话是
 * "工具级 `TOOL_EXECUTION_TIMEOUT_MS` 20s 也未必够"）。
 *
 * 必须**大于**客户端的图模式超时（`LIGHTRAG_GRAPH_DEFAULT_TIMEOUT_MS` = 60s），
 * 否则客户端还没来得及报"检索超时"，工具层就先把它判死了——那样 timeout 信封里
 * 只剩一句笼统的 "Tool execution timed out."，丢掉了真正有用的原因。
 */
export const RETRIEVAL_TOOL_EXECUTION_TIMEOUT_MS = 65_000;

/** Scoring weights used when ranking daily-record mutation targets. */
export const MUTATION_MATCH_WEIGHTS = {
  kind: 10,
  value: 8,
  title: 9,
  note: 9,
  positionBonus: 3,
} as const;

// ---------------------------------------------------------------------------
// Message templates
// ---------------------------------------------------------------------------

export const REQUEST_RANGE_CAP_MESSAGE = (
  requestedDays: number,
  maxRangeDays: number,
) =>
  `Requested ${String(requestedDays)} days, but range reads are capped at ${String(maxRangeDays)} days.`;

export const DEFAULT_RANGE_FALLBACK_MESSAGE = (defaultRangeDays: number) =>
  `No explicit range detected, so the lookup defaulted to the last ${String(defaultRangeDays)} days.`;

export const RANGE_TRUNCATED_MESSAGE = (maxRangeDays: number) =>
  `Requested range exceeded ${String(maxRangeDays)} days and was truncated.`;

/**
 * 餐食 digest 窗口被服务端封顶时的说明。
 *
 * `requestedDays` 为 null 只在「模型没传 `days`」时出现，而那种情况不会封顶
 * （`clampPositiveInt` 未传值时按 fallback 走、`capped` 为 false）——所以这里保留
 * 一句话兜底，措辞与 [MEAL_DIGEST_LIMIT_CAP_MESSAGE] 同构，避免将来封顶条件变化时
 * 又渲染出「请求了 30 天，上限 30 天」这种自相矛盾的句子。
 */
export const MEAL_DIGEST_DAYS_CAP_MESSAGE = (
  requestedDays: number | null,
  maxDays: number,
) =>
  requestedDays === null
    ? `The meal-analysis window was capped at ${String(maxDays)} days.`
    : `Requested ${String(requestedDays)} days of meal analysis, but the digest is capped at ${String(maxDays)} days.`;

/**
 * 餐食 digest 只返回最新 `maxLimit` 条时的说明。
 *
 * `requestedLimit` 为 null 表示模型**没有传** `limit`（或传了不可用的值），只是窗口内的
 * 已分析餐食比服务端上限多——此时不能说成「你请求了 N 条」，否则模型会读到
 * 「Requested 20 meals, but the digest returns at most 20 analyzed meals」这种自相矛盾的
 * 句子（两个数字相同，且它根本没请求过）。两条分支因此给不同措辞。
 */
export const MEAL_DIGEST_LIMIT_CAP_MESSAGE = (
  requestedLimit: number | null,
  maxLimit: number,
) =>
  requestedLimit === null
    ? `More analyzed meals were found than the digest returns per call; only the newest ${String(maxLimit)} are included.`
    : `Requested ${String(requestedLimit)} meals, but the digest returns at most ${String(maxLimit)} analyzed meals.`;

/**
 * `reason_ontology` 的行数上限被服务端夹紧时的说明。
 *
 * 与 [MEAL_DIGEST_LIMIT_CAP_MESSAGE] 同构：`requestedLimit` 为 null 表示模型没有传
 * `limit`（或传了不可用的值），此时只是按默认值读取，不能说成「你请求了 N 行」。
 */
export const ONTOLOGY_LIMIT_CAP_MESSAGE = (
  requestedLimit: number | null,
  maxLimit: number,
) =>
  requestedLimit === null
    ? `The ontology query returns at most ${String(maxLimit)} rows per call.`
    : `Requested ${String(requestedLimit)} rows, but the ontology query returns at most ${String(maxLimit)} rows.`;

/**
 * `query_hypergraph` 的行数上限被夹紧时的说明。
 *
 * 与 [ONTOLOGY_LIMIT_CAP_MESSAGE] 同构：`requestedLimit` 为 null 表示模型没传
 * `limit`（或传了不可用的值），此时只是按默认值读取，不能说成「你请求了 N 行」。
 */
export const HYPERGRAPH_LIMIT_CAP_MESSAGE = (
  requestedLimit: number | null,
  maxLimit: number,
) =>
  requestedLimit === null
    ? `The hypergraph query returns at most ${String(maxLimit)} rows per call.`
    : `Requested ${String(requestedLimit)} rows, but the hypergraph query returns at most ${String(maxLimit)} rows.`;

// ---------------------------------------------------------------------------
// Shared domain types
// ---------------------------------------------------------------------------

export type ToolDateRange = {
  startDate: string;
  endDate: string;
};

export type ToolRecordItem = {
  id: string;
  kind: RecordKind;
  occurredAt: string;
  title: string | null;
  value: string | null;
  unit: string | null;
  note: string | null;
  tags: string[];
  payload: Record<string, unknown> | null;
  mealAnalysisStatus?: string | null;
  mealAnalysisUpdatedAt?: string | null;
  mealAnalysisFailureReason?: string | null;
  mealHeadline?: string | null;
  mealCalorieMin?: number | null;
  mealCalorieMax?: number | null;
  mealCalorieBucket?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ToolSingleDateResolution = {
  date: string;
  matchedBy: string[];
  ambiguities: string[];
};

/**
 * One analyzed meal in the meal-analysis digest.
 *
 * 读侧来源刻意分层：`analyzed` 判定、`headline` 与 `calorieRange` 全部取**投影列**
 * （`userRecord.mealHeadline` / `mealCalorie*`），只有 `items` / `dishes` 明细
 * 才回到 `payload.mealAnalysis`；没有分析结果（`analyzing` / `analysis_failed`）的
 * 餐食不进 digest，其 payload 也从不解析。
 *
 * `title` 是记录自身的标题（客户端写入的餐次名，例如「午饭」）：餐食记录没有稳定的
 * 餐次码，凭标题猜 `lunch` 之类正是本链路要废掉的文本启发式，所以原样回标题。
 */
export type ToolMealAnalysisDigestEntry = {
  date: string;
  occurredTime: string | null;
  title: string | null;
  headline: string | null;
  calorieRange: {
    min: number;
    max: number;
    unit: 'kcal';
    bucket: string | null;
  } | null;
  items: Array<{
    rank: number;
    kind: string;
    polarity: string;
    headline: string;
    detail: string;
  }>;
  dishes: string[];
};

export type ToolMealAnalysisDigest = {
  /** Window actually used after the server cap. */
  startDate: string;
  endDate: string;
  windowDays: number;
  limit: number;
  /** What the model asked for (null when the argument was absent or unusable). */
  requestedDays: number | null;
  requestedLimit: number | null;
  daysCapped: boolean;
  limitCapped: boolean;
  /** Analyzed meals found in the window, before the `limit` cut. */
  analyzedMealCount: number;
  meals: ToolMealAnalysisDigestEntry[];
};

export type ToolRangeResolution = ToolDateRange & {
  matchedBy: string[];
  ambiguities: string[];
  truncated: boolean;
  requestedDays: number | null;
};

export type ToolMutationHints = {
  kindHint: string | null;
  numericHint: string | null;
  titleHint: string | null;
  noteHint: string | null;
};

export type ToolMutationRankedRecord = {
  record: ToolRecordItem;
  score: number;
  matchedBy: string[];
};

export type ToolMutationTargetMatch = {
  date: string;
  record: ToolRecordItem | null;
  matchedBy: string[];
  ambiguities: string[];
  reason: string;
  confidence: AssistantReadConfidence;
  candidateCount: number;
};
