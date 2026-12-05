import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { EnvKey } from '../../../../../../config/env/env-keys.enum.js';
import { RuntimeConfigService } from '../../../../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../../../../config/runtime/runtime-config.types.js';
import type {
  AssistantReadConfidence,
  AssistantReadCoverage,
  AssistantReadResultEnvelope,
  AssistantToolExecutionContext,
} from '../../../../application/ports/assistant.js';
import {
  ASSISTANT_HYPERGRAPH,
  HYPERGRAPH_DEFAULT_LIMIT,
  HYPERGRAPH_MAX_LIMIT,
  HYPERGRAPH_SOURCE_TIER,
  isRewritableHypergraphFailure,
  type HypergraphAvailability,
  type HypergraphCallFailure,
  type HypergraphQueryOutcome,
} from '../../../../application/ports/hypergraph.js';
import { buildReadEnvelope } from '../../../http/presenters/proposal.js';
import { HYPERGRAPH_LIMIT_CAP_MESSAGE } from '../shared/tool-constants.js';

/** 该工具在参数边界拒绝非法入参的统一前缀。 */
const INVALID_ARGUMENT_PREFIX = 'Invalid query_hypergraph arguments';

/**
 * 结果集序列化预算（字符）。
 *
 * 行数上限不等于体积上限：一行可以带一整段 `description`，而信封会整体进模型
 * 上下文。超预算就截断并标 `truncated`——模型读到的应是"还有但没给全"，
 * 而不是让一次工具调用把上下文吃掉。
 */
const MAX_RESULT_CHARS = 16000;

const SOURCE_TIER_NOTE =
  'DrugBank structured facts ingested deterministically into a TypeDB hypergraph; relations carry several named roles at once.';

/**
 * 可核验性的判定：有行且**有证据**才叫 `citable`。
 *
 * 这是一个诚实性判断，不是措辞。超图的断言是关系实例本身，`supported-by`
 * 指向 `article`；语句若没把证据投影出来（或这批断言还没有证据记录），
 * 这些行就无法回溯，说成 `citable` 等于给了一句无法核实的话。零行时无可断言。
 */
function resolveVerifiability(rowCount: number, evidenceCount: number): string {
  if (rowCount === 0) {
    return 'citable';
  }
  return evidenceCount > 0 ? 'citable' : 'uncited';
}

/**
 * 知识超图谱工具：`query_hypergraph`（计划 §4.3「宽模式」）。
 *
 * 与 `reason_ontology` 的本质区别：那条链路由**我们**生成 Cypher（模型出问题
 * 描述，服务端生成语句），这条由**模型自己写 TypeQL**——服务端只做只读 /
 * 单语句 / 超时三道闸门，并把结构化的拒绝回喂给模型重写。
 *
 * 因此这里没有生成器、没有重试循环：重试是模型在下一轮自己发起的，工具要做的是
 * **把拒绝说清楚**（哪一类、服务端原话是什么、怎么改），而不是替它重写。把
 * 重试塞进工具会让一次调用变成多轮模型往返，而模型本来就还会再被调用一次。
 */
@Injectable()
export class AssistantToolHypergraphQueryService {
  private readonly logger = new Logger(
    AssistantToolHypergraphQueryService.name,
  );

  constructor(
    @Inject(ASSISTANT_HYPERGRAPH)
    private readonly hypergraph: HypergraphAvailability,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {}

  /**
   * 本次调用允许的行数上界。每次读一遍：调低上限应当立刻收窄模型能要的窗口，
   * 而不是等重启。
   */
  private readMaxLimit(): number {
    return (
      this.runtimeConfig?.getSnapshot().values[EnvKey.HYPERGRAPH_MAX_LIMIT] ??
      HYPERGRAPH_MAX_LIMIT
    );
  }

  async queryHypergraph(
    context: AssistantToolExecutionContext,
  ): Promise<AssistantReadResultEnvelope> {
    const parsed = parseArguments(context.toolArgs, this.readMaxLimit());

    if (!parsed.ok) {
      return this.buildEnvelope({
        parsed: parsed.parsed,
        result: buildEmptyResult(),
        coverage: { status: 'empty', reason: parsed.reason },
        confidence: { level: 'low', reason: parsed.reason },
        verifiability: 'unavailable',
        tables: [],
      });
    }

    const { parsed: query } = parsed;

    if (!this.hypergraph.isEnabled()) {
      return this.buildUnavailableEnvelope({
        query,
        reason:
          'The knowledge hypergraph is not configured on this deployment; queries cannot run.',
        tables: [],
      });
    }

    const outcome = await this.hypergraph.query({
      typeql: query.typeql,
      params: query.params,
      limit: query.limit,
    });

    if (outcome.isErr()) {
      return this.buildFailureEnvelope(query, outcome.error);
    }

    return this.buildSuccessEnvelope(query, outcome.value);
  }

  /**
   * 失败信封：**拒绝**与**不可用**分开说。
   *
   * 拒绝（语法错 / 多语句 / 写了 / 用了不支持的构造）是模型能改的，信封里给出
   * 服务端原话与一句"怎么改"；不可用（连不上 / 超时 / 鉴权 / 5xx）重写多少次
   * 都一样，必须说成 `unavailable`，否则模型会以为问题出在自己的语句上。
   */
  private buildFailureEnvelope(
    query: HypergraphQuery,
    failure: HypergraphCallFailure,
  ): AssistantReadResultEnvelope {
    const rewritable = isRewritableHypergraphFailure(failure);

    const reason = rewritable
      ? `The hypergraph refused this statement (${failure.errorKind ?? 'rejected'}): ${failure.detail ?? failure.reason}`
      : `The knowledge hypergraph is unavailable: ${failure.reason}`;

    this.logger.warn(
      `query_hypergraph ${rewritable ? 'rejected' : 'unavailable'} (kind=${failure.kind}, reason=${failure.errorKind ?? 'none'}): ${failure.detail ?? failure.reason}`,
    );

    return this.buildEnvelope({
      parsed: query,
      result: {
        ...buildEmptyResult(),
        typeql: query.typeql,
        errorKind: failure.errorKind,
        errorKindLabel: failure.kind,
        rewritable,
        lastError: failure.detail ?? failure.reason,
      },
      coverage: { status: 'empty', reason },
      confidence: {
        level: 'low',
        reason: rewritable
          ? 'The statement was rejected before it ran; no evidence was read. Rewrite it and call again.'
          : 'Hypergraph service unavailable — no evidence was read.',
      },
      verifiability: 'unavailable',
      tables: [],
    });
  }

  private buildSuccessEnvelope(
    query: HypergraphQuery,
    outcome: HypergraphQueryOutcome,
  ): AssistantReadResultEnvelope {
    const budget = applyRowBudget(outcome.rows);
    const truncated = outcome.truncated || budget.dropped;
    const rowCount = budget.rows.length;

    const coverage: AssistantReadCoverage =
      rowCount === 0
        ? {
            status: 'empty',
            reason:
              'The hypergraph holds no assertion matching this statement. That is a fact about the ingested data, not proof the relationship does not exist.',
          }
        : truncated
          ? {
              status: 'partial',
              reason: `Result truncated to ${String(rowCount)} rows.`,
            }
          : { status: 'complete', reason: null };

    const confidence: AssistantReadConfidence =
      rowCount === 0
        ? {
            level: 'low',
            reason: 'No matching assertion exists in the knowledge hypergraph.',
          }
        : truncated
          ? {
              level: 'medium',
              reason: 'The hypergraph returned a truncated result set.',
            }
          : {
              level: 'high',
              reason:
                'Deterministic TypeQL over the ingested DrugBank hypergraph; the executed statement is returned for review.',
            };

    return this.buildEnvelope({
      parsed: query,
      result: {
        typeql: query.typeql,
        columns: outcome.columns,
        rows: budget.rows,
        rowCount,
        truncated,
        elapsedMs: outcome.elapsedMs,
        evidence: outcome.evidence,
        evidenceCount: outcome.evidence.length,
        sourceTier: HYPERGRAPH_SOURCE_TIER,
        sourceNote: SOURCE_TIER_NOTE,
        evidenceNote:
          'Evidence rows name the source article behind the assertions above. An empty list means the statement did not project it, or this batch of assertions carries no stored evidence yet — it is not a claim that no source exists.',
      },
      coverage,
      confidence,
      verifiability: resolveVerifiability(rowCount, outcome.evidence.length),
      tables: ['knowledge_hypergraph'],
    });
  }

  /** 服务不可用 / 未配置：明确的"没有证据可读"，不是"确实没有"。 */
  private buildUnavailableEnvelope(input: {
    query: HypergraphQuery;
    reason: string;
    tables: string[];
  }): AssistantReadResultEnvelope {
    this.logger.warn(input.reason);

    return this.buildEnvelope({
      parsed: input.query,
      result: buildEmptyResult(),
      coverage: { status: 'empty', reason: input.reason },
      confidence: {
        level: 'low',
        reason: 'Hypergraph service unavailable — no evidence was read.',
      },
      verifiability: 'unavailable',
      tables: input.tables,
    });
  }

  private buildEnvelope(input: {
    parsed: HypergraphQuery;
    result: Record<string, unknown>;
    coverage: AssistantReadCoverage;
    confidence: AssistantReadConfidence;
    verifiability: string;
    tables: string[];
  }): AssistantReadResultEnvelope {
    // 夹紧这件事必须写在信封里：只回传夹紧后的值，模型看到的是"要 500 行又只拿到
    // 100 行"且没有任何解释，于是继续要更大的窗口。
    const ambiguities = input.parsed.limitCapped
      ? [
          HYPERGRAPH_LIMIT_CAP_MESSAGE(
            input.parsed.requestedLimit,
            input.parsed.limit,
          ),
        ]
      : [];

    return buildReadEnvelope({
      toolName: 'query_hypergraph',
      query: {
        typeql: input.parsed.typeql,
        params: input.parsed.params,
        limit: input.parsed.limit,
        requestedLimit: input.parsed.requestedLimit,
        limitCapped: input.parsed.limitCapped,
      },
      result: { ...input.result, verifiability: input.verifiability },
      coverage: input.coverage,
      timeRange: { timezone: 'UTC', startDate: null, endDate: null },
      confidence: input.confidence,
      ambiguities,
      tables: input.tables,
    });
  }
}

function buildEmptyResult(): Record<string, unknown> {
  return {
    typeql: null,
    columns: [],
    rows: [],
    rowCount: 0,
    truncated: false,
    evidence: [],
    evidenceCount: 0,
  };
}

/** `limit` 的完整口径：模型要的值、实际生效的值、以及两者是否不同。 */
type HypergraphLimitResolution = {
  limit: number;
  requestedLimit: number | null;
  limitCapped: boolean;
};

type HypergraphQuery = HypergraphLimitResolution & {
  typeql: string;
  params: Record<string, string>;
};

/**
 * 参数解析：`typeql` 必填，`params` 只收标量字符串，`limit` 越界即夹到合法区间。
 *
 * 返回判别式联合而不是抛异常：非法参数是正常的"模型给错了"情形，应该变成
 * 一个可读的空信封让它自我纠正，而不是把整条 graph 打挂。
 */
function parseArguments(
  toolArgs: Record<string, unknown> | undefined,
  maxLimit: number,
):
  | { ok: true; parsed: HypergraphQuery }
  | { ok: false; parsed: HypergraphQuery; reason: string } {
  const args = toolArgs ?? {};
  const rawTypeql = typeof args['typeql'] === 'string' ? args['typeql'] : '';
  const typeql = rawTypeql.trim();
  const limitInfo = normalizeLimit(args['limit'], maxLimit);
  const params = normalizeParams(args['params']);
  const parsed: HypergraphQuery = { ...limitInfo, typeql, params };

  if (typeql.length === 0) {
    return {
      ok: false,
      parsed,
      reason: `${INVALID_ARGUMENT_PREFIX}: "typeql" must not be empty.`,
    };
  }

  return { ok: true, parsed };
}

function normalizeLimit(
  limit: unknown,
  maxLimit: number,
): HypergraphLimitResolution {
  if (typeof limit !== 'number' || Number.isNaN(limit)) {
    return {
      limit: HYPERGRAPH_DEFAULT_LIMIT,
      requestedLimit: null,
      limitCapped: false,
    };
  }
  const requested = Math.trunc(limit);
  const resolved = Math.max(1, Math.min(maxLimit, requested));
  return {
    limit: resolved,
    requestedLimit: requested,
    limitCapped: resolved !== requested,
  };
}

/**
 * 只放行标量参数：服务端 `render` 会把它们渲染成 TypeQL 字面量，复合值没有意义。
 *
 * 这里不转义、不改写——转义是服务端占位符渲染的唯一职责。两侧都做一次只会
 * 让"谁负责引号"重新变成两个答案。
 */
function normalizeParams(value: unknown): Record<string, string> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const normalized: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string') {
      normalized[key] = entry;
    } else if (typeof entry === 'number' || typeof entry === 'boolean') {
      normalized[key] = String(entry);
    }
  }
  return normalized;
}

/** 按序列化体积裁剪行，返回是否发生裁剪。 */
function applyRowBudget(rows: readonly Record<string, unknown>[]): {
  rows: Record<string, unknown>[];
  dropped: boolean;
} {
  const kept: Record<string, unknown>[] = [];
  let used = 0;

  for (const row of rows) {
    const size = JSON.stringify(row).length;
    if (kept.length > 0 && used + size > MAX_RESULT_CHARS) {
      return { rows: kept, dropped: true };
    }
    kept.push(row);
    used += size;
  }

  return { rows: kept, dropped: false };
}
