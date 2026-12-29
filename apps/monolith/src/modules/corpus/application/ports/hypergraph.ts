/**
 * 知识超图谱端口（TypeDB + TypeQL）。
 *
 * 与 `semantica.types.ts` 的分工：那条链路是**本体图谱**（Neo4j + Cypher +
 * SHACL + 规则推理），这条是**知识超图谱**（TypeDB + 具名角色 + 角色基数）。
 * 两条并存，谁也不是谁的替代——所以这里刻意不复用 Semantica 的类型、常量或
 * 错误词表：两个 sidecar 的拒绝类别、来源等级与数据形状都不同，合并成一个
 * "图工具"的抽象会让其中一侧的语义被另一侧拖着走。
 *
 * 错误语义走 gRPC 自己的模型（AIP-193）：`reason` 来自 `google.rpc.ErrorInfo`，
 * 与 `packages/contracts/proto/knowledge_hypergraph/v1/knowledge_hypergraph.proto`
 * 的注释一一对应。这里的 {@link HYPERGRAPH_ERROR_REASONS} 是它的 TypeScript 投影。
 *
 * ## 为什么返回值是 `Result` 而不是抛异常
 *
 * 失败在这里是**常事**：模型写的语句会被拒绝、库可能没起来、查询可能超时。
 * 用异常表达它们，调用方就只能 `try/catch` 把"语句写错了"和"服务挂了"合成
 * 一个分支——而那正是本模块反复点名的静默降级。`Result` 让每个调用点都必须
 * 说出失败怎么处理。
 *
 * 错误类型故意是 {@link HypergraphCallFailure} 而不是 `DomainFailure`：
 * 它不过 HTTP、不进 Problem Details，它的去处是**工具信封**（告诉模型怎么改
 * 语句）。映射成 `DomainFailure` 只能把 `reason` 塞进 `errors` 再取回来，
 * 多一层转发、少一层类型。
 */

import type { ResultAsync } from '../../../../common/result/index.js';

/** DI token；字符串而非类，这样 Nest 的解析错误会念出可读的端口名。 */
export const ASSISTANT_HYPERGRAPH = 'ASSISTANT_HYPERGRAPH';

/** `ErrorInfo.reason` 的取值（UPPER_SNAKE_CASE，域内唯一）。 */
export const HYPERGRAPH_ERROR_REASONS = [
  'SYNTAX_ERROR',
  'MULTIPLE_STATEMENTS',
  'NOT_READ_ONLY',
  'UNSUPPORTED_FEATURE',
  'TIMEOUT',
  'STORE_UNAVAILABLE',
  'INTERNAL',
] as const;

export type HypergraphErrorReason = (typeof HYPERGRAPH_ERROR_REASONS)[number];

/** 模型没给行数时读取的行数。 */
export const HYPERGRAPH_DEFAULT_LIMIT = 25;

/**
 * 代码基线：**广告给模型的上界**。
 *
 * 运行时快照的 `HYPERGRAPH_MAX_LIMIT` 覆盖它，服务端夹紧读同一个键——声明一个
 * 服务端随后会裁掉的窗口，只会让模型继续要更大的值。
 */
export const HYPERGRAPH_MAX_LIMIT = 100;

/** 来源等级：DrugBank 结构化字段确定性灌入，不经 LLM 抽取。 */
export const HYPERGRAPH_SOURCE_TIER = 'drugbank_hypergraph';

/**
 * 一次成功查询的结果。
 *
 * 投影是开放集合（语句由模型自己写），因此 `rows` 是记录而非固定字段；
 * `typeql` 在工具层补进信封，供复核"这句话是从哪条语句跑出来的"。
 */
export interface HypergraphQueryOutcome {
  readonly columns: readonly string[];
  readonly rows: readonly Record<string, unknown>[];
  /**
   * 断言级证据（`pubmed-id` / `citation` 等），形状由语句决定。
   *
   * 为空有两种可能，且都**不是**"没有证据"的断言：语句没把证据投影出来，或
   * 这批断言在超图里还没有证据记录（P0 只导了类型、未导 `supported-by` 数据）。
   * 工具层据此把可核验性报成 `uncited`，而不是把它说成已验证。
   */
  readonly evidence: readonly Record<string, unknown>[];
  readonly truncated: boolean;
  readonly elapsedMs: number;
}

/**
 * 调用失败类别（与 LightRAG / Semantica 客户端同形）。
 *
 * `rejected` 是**语句**的问题（sidecar 拒绝了它），其余是链路问题。这个区分
 * 决定信封怎么说，也决定"要不要让模型重写一次"。
 */
export type HypergraphFailureKind =
  | 'disabled'
  | 'unreachable'
  | 'timeout'
  | 'unauthorized'
  | 'rejected'
  | 'server_error'
  | 'malformed_response';

export interface HypergraphCallFailure {
  readonly kind: HypergraphFailureKind;
  readonly reason: string;
  /** gRPC canonical 状态码；网络层失败为 null。 */
  readonly code: number | null;
  /** `ErrorInfo.reason`；拿不到时为 null。 */
  readonly errorKind: HypergraphErrorReason | null;
  readonly detail: string | null;
}

/** 探活结果。`available: false` 是**正常的健康答案**，不是异常。 */
export interface HypergraphHealth {
  readonly available: boolean;
  readonly database: string | null;
  readonly serverVersion: string | null;
  readonly error: string | null;
}

/**
 * 工具适配器使用的端口形状；实现在 `infrastructure/retrieval`。
 *
 * 两个方法都返回 `ResultAsync`：拒绝、超时、不可达都是**取值**，调用方必须
 * 逐一分派，而不是用一个 `catch` 把它们抹成同一句话。
 */
export interface HypergraphAvailability {
  isEnabled(): boolean;
  buildDisabledFailure(): HypergraphCallFailure;
  query(input: {
    readonly typeql: string;
    readonly params?: Readonly<Record<string, string>>;
    readonly limit?: number;
  }): ResultAsync<HypergraphQueryOutcome, HypergraphCallFailure>;
  health(): ResultAsync<HypergraphHealth, HypergraphCallFailure>;
}

/**
 * 这次失败是否**由语句本身引起、并且可以被改对**。
 *
 * 只有四类：语法错、多语句、写了非只读、用了不支持的构造。其余（连不上、
 * 超时、鉴权、5xx）重写多少次都一样——把它们说成"改改写就行"会让模型在一条
 * 死链路上反复重试，把一次工具调用耗成节点超时。
 */
export function isRewritableHypergraphFailure(
  failure: HypergraphCallFailure,
): boolean {
  if (failure.kind !== 'rejected') return false;
  return (
    failure.errorKind === 'SYNTAX_ERROR' ||
    failure.errorKind === 'MULTIPLE_STATEMENTS' ||
    failure.errorKind === 'NOT_READ_ONLY' ||
    failure.errorKind === 'UNSUPPORTED_FEATURE'
  );
}
