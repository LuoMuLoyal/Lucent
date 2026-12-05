import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import { RuntimeConfigService } from '../../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../../config/runtime/runtime-config.types.js';
import { HYPERGRAPH_DEFAULT_TIMEOUT_MS } from '../../../../config/env/sidecar-defaults.js';
import { errAsync, fromPromise } from '../../../../common/result/index.js';
import type { ResultAsync } from '../../../../common/result/index.js';
import {
  HYPERGRAPH_ERROR_REASONS,
  type HypergraphAvailability,
  type HypergraphCallFailure,
  type HypergraphErrorReason,
  type HypergraphHealth,
  type HypergraphQueryOutcome,
} from '../../application/ports/hypergraph.js';

/**
 * Lucent → knowledge-hypergraph（TypeDB 知识超图谱）的 gRPC 客户端。
 *
 * 与 semantica 客户端的分工：那条链路是**本体图谱**（Neo4j + SHACL + Cypher），
 * 这条是**知识超图谱**（TypeDB + 具名角色 + TypeQL）。两条并存、各自独立。
 *
 * 契约来自仓库共享的 `packages/contracts/proto`，用 proto-loader 在运行时读取，
 * 报文类型由 loader 的 Definition 给出 —— 这里**不手写**任何报文接口，避免与
 * proto 形成第二事实源。
 *
 * 失败**不抛异常**：每次调用返回 `ResultAsync`，错误是带 `kind` 与
 * `ErrorInfo.reason` 的值。理由见端口文件的说明——拒绝、超时、不可达都是
 * 常事，调用方必须逐一分派；一个 `catch` 会把"语句写错了"抹成"服务挂了"。
 * gRPC 回调层的异常由 `fromPromise` 收口，本类里没有 try/catch。
 */

interface LoadedQueryReply {
  columns?: readonly string[];
  rows?: readonly Record<string, unknown>[];
  evidence?: readonly Record<string, unknown>[];
  truncated?: boolean;
  elapsed_ms?: number;
}

interface LoadedHealthReply {
  available?: boolean;
  database?: string;
  server_version?: string;
  error?: string;
}

type QueryCallback = (
  error: grpc.ServiceError | null,
  reply?: LoadedQueryReply,
) => void;

interface LoadedClient {
  Query(
    request: { typeql: string; params: Record<string, string>; limit: number },
    metadata: grpc.Metadata,
    options: grpc.CallOptions,
    callback: QueryCallback,
  ): void;
  Health(
    request: Record<string, never>,
    metadata: grpc.Metadata,
    options: grpc.CallOptions,
    callback: (
      error: grpc.ServiceError | null,
      reply?: LoadedHealthReply,
    ) => void,
  ): void;
}

/** 客户端设置，每次调用重读（缓存会忽略运行时推送）。 */
interface HypergraphSettings {
  readonly enabled: boolean;
  readonly target: string;
  readonly timeoutMs: number;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTRACT_ROOT = resolve(
  HERE,
  '../../../../../../..',
  'packages/contracts/proto',
);

@Injectable()
export class HypergraphClient implements HypergraphAvailability {
  private readonly logger = new Logger(HypergraphClient.name);
  private client: LoadedClient | null = null;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {}

  /**
   * 当前设置，**每次调用重读**。
   *
   * 缓存进字段会忽略运行时推送——而推送的意义正是让它立刻生效。快照没有该键时
   * 回落到环境变量（单测与未注入运行时配置的引导期就是这个形态）。
   */
  private readSettings(): HypergraphSettings {
    const values = this.runtimeConfig?.getSnapshot().values;
    return {
      enabled:
        values?.[EnvKey.HYPERGRAPH_ENABLED] ??
        this.config.get<string>(EnvKey.HYPERGRAPH_ENABLED) === 'true',
      target:
        this.config.get<string>(EnvKey.HYPERGRAPH_GRPC_TARGET) ??
        'hypergraph:1730',
      timeoutMs:
        values?.[EnvKey.HYPERGRAPH_TIMEOUT_MS] ??
        this.config.get<number>(EnvKey.HYPERGRAPH_TIMEOUT_MS) ??
        HYPERGRAPH_DEFAULT_TIMEOUT_MS,
    };
  }

  isEnabled(): boolean {
    return this.readSettings().enabled;
  }

  buildDisabledFailure(): HypergraphCallFailure {
    return {
      kind: 'disabled',
      reason: 'Knowledge hypergraph is not configured on this deployment.',
      code: null,
      errorKind: null,
      detail: null,
    };
  }

  private ensureClient(target: string): LoadedClient {
    if (this.client) return this.client;
    const definition = protoLoader.loadSync(
      resolve(
        CONTRACT_ROOT,
        'knowledge_hypergraph/v1/knowledge_hypergraph.proto',
      ),
      {
        keepCase: true,
        longs: String,
        enums: Number,
        defaults: false,
        oneofs: true,
      },
    );
    const loaded = grpc.loadPackageDefinition(definition) as unknown as {
      knowledge_hypergraph: {
        v1: {
          KnowledgeHypergraph: new (
            target: string,
            credentials: grpc.ChannelCredentials,
          ) => LoadedClient;
        };
      };
    };
    this.client = new loaded.knowledge_hypergraph.v1.KnowledgeHypergraph(
      target,
      grpc.credentials.createInsecure(),
    );
    return this.client;
  }

  /** bearer 头：契约里 `Query` 校验它，`Health` 免鉴权。 */
  private metadata(includeToken: boolean): grpc.Metadata {
    const metadata = new grpc.Metadata();
    if (!includeToken) return metadata;
    const token = this.config.get<string>(EnvKey.HYPERGRAPH_API_TOKEN);
    if (token) metadata.set('authorization', `Bearer ${token}`);
    return metadata;
  }

  /**
   * 执行一条只读 TypeQL。语句里的 `?name` 占位符由服务端按类型替换。
   *
   * `limit` 为 0 表示"用服务端配置值"——契约如此，所以这层不再猜一个数字。
   */
  query(input: {
    typeql: string;
    params?: Readonly<Record<string, string>>;
    limit?: number;
  }): ResultAsync<HypergraphQueryOutcome, HypergraphCallFailure> {
    const settings = this.readSettings();
    if (!settings.enabled) {
      return errAsync(this.buildDisabledFailure());
    }

    return fromPromise(
      this.callQuery(settings, input),
      (error): HypergraphCallFailure => this.classifyFailure(error, settings),
    ).map((reply): HypergraphQueryOutcome => ({
      columns: reply.columns ?? [],
      rows: (reply.rows ?? []).map(structToRecord),
      evidence: (reply.evidence ?? []).map(structToRecord),
      truncated: reply.truncated ?? false,
      elapsedMs: reply.elapsed_ms ?? 0,
    }));
  }

  /**
   * 探活：开一次 read 事务，报库名与可达性。
   *
   * 不可达是**答案**而不是失败：探针抛错会让它自己变成故障源，调用方于是拿不到
   * "服务没起来"与"服务起着但库是空的"这个区别。
   */
  health(): ResultAsync<HypergraphHealth, HypergraphCallFailure> {
    const settings = this.readSettings();
    if (!settings.enabled) {
      return errAsync(this.buildDisabledFailure());
    }

    return fromPromise(
      this.callHealth(settings),
      (error): HypergraphCallFailure => this.classifyFailure(error, settings),
    ).map((reply) => ({
      available: reply.available === true,
      database: reply.database ?? null,
      serverVersion: reply.server_version ?? null,
      error: reply.error ?? null,
    }));
  }

  private callQuery(
    settings: HypergraphSettings,
    input: {
      typeql: string;
      params?: Readonly<Record<string, string>>;
      limit?: number;
    },
  ): Promise<LoadedQueryReply> {
    return new Promise<LoadedQueryReply>((resolveReply, reject) => {
      this.ensureClient(settings.target).Query(
        {
          typeql: input.typeql,
          params: { ...(input.params ?? {}) },
          limit: input.limit ?? 0,
        },
        this.metadata(true),
        { deadline: Date.now() + settings.timeoutMs },
        (error, message) => {
          if (error) {
            reject(error);
            return;
          }
          resolveReply(message ?? {});
        },
      );
    });
  }

  private callHealth(settings: HypergraphSettings): Promise<LoadedHealthReply> {
    return new Promise<LoadedHealthReply>((resolveReply, reject) => {
      this.ensureClient(settings.target).Health(
        {},
        this.metadata(false),
        { deadline: Date.now() + settings.timeoutMs },
        (error, message) => {
          if (error) {
            reject(error);
            return;
          }
          resolveReply(message ?? {});
        },
      );
    });
  }

  /**
   * 把 gRPC 失败翻译成端口类别。
   *
   * 类别由**状态码**决定，`ErrorInfo.reason` 只用来区分"服务端因超时取消"与
   * "客户端截止时间到了"：两者都值得说成 timeout，但只有前者意味着语句太贵。
   */
  private classifyFailure(
    error: unknown,
    settings: HypergraphSettings,
  ): HypergraphCallFailure {
    const serviceError = asServiceError(error);
    if (serviceError == null) {
      this.logger.warn(
        `Hypergraph call failed before reaching the server: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        kind: 'unreachable',
        reason: 'Knowledge hypergraph service is unreachable.',
        code: null,
        errorKind: null,
        detail: error instanceof Error ? error.message : null,
      };
    }

    const errorKind = readErrorInfoReason(serviceError);
    const code = serviceError.code;
    // 服务端没给原因时 details 是空串，换算成 null，好让信封说「没有细节」而不是空引号。
    const rawDetail: unknown = serviceError.details;
    const detail =
      typeof rawDetail === 'string' && rawDetail.length > 0 ? rawDetail : null;

    if (code === grpc.status.DEADLINE_EXCEEDED || errorKind === 'TIMEOUT') {
      this.logger.warn(
        `Hypergraph query timed out after ${String(settings.timeoutMs)}ms: ${detail ?? 'no detail'}`,
      );
      return {
        kind: 'timeout',
        reason: `Knowledge hypergraph query timed out after ${String(settings.timeoutMs)}ms.`,
        code,
        errorKind,
        detail,
      };
    }
    if (code === grpc.status.UNAVAILABLE) {
      this.logger.warn(
        `Hypergraph is unreachable (${settings.target}): ${detail ?? 'no detail'}`,
      );
      return {
        kind: 'unreachable',
        reason: 'Knowledge hypergraph service is unreachable.',
        code,
        errorKind,
        detail,
      };
    }
    if (
      code === grpc.status.UNAUTHENTICATED ||
      code === grpc.status.PERMISSION_DENIED
    ) {
      this.logger.warn(
        `Hypergraph rejected the call (${String(code)}): ${detail ?? 'no detail'}`,
      );
      return {
        // PERMISSION_DENIED 在契约里只用于 NOT_READ_ONLY（语句写了），那是**语句**
        // 的问题而不是凭据的问题；缺/错 token 是 UNAUTHENTICATED。
        kind: errorKind === 'NOT_READ_ONLY' ? 'rejected' : 'unauthorized',
        reason:
          errorKind === 'NOT_READ_ONLY'
            ? (detail ?? 'The statement is not read-only.')
            : 'Knowledge hypergraph rejected the request.',
        code,
        errorKind,
        detail,
      };
    }
    if (code === grpc.status.INVALID_ARGUMENT || errorKind === 'SYNTAX_ERROR') {
      this.logger.warn(
        `Hypergraph rejected the statement (${errorKind ?? String(code)}): ${detail ?? 'no detail'}`,
      );
      return {
        kind: 'rejected',
        reason: detail ?? 'Knowledge hypergraph rejected the statement.',
        code,
        errorKind,
        detail,
      };
    }
    if (code === grpc.status.UNIMPLEMENTED) {
      this.logger.warn(
        `Hypergraph does not support the statement: ${detail ?? 'no detail'}`,
      );
      return {
        kind: 'rejected',
        reason:
          detail ??
          'The statement uses a construct this service does not support.',
        code,
        errorKind,
        detail,
      };
    }

    this.logger.warn(
      `Hypergraph call failed (${String(code)}): ${detail ?? 'no detail'}`,
    );
    return {
      kind: 'server_error',
      reason: 'Knowledge hypergraph service failed.',
      code,
      errorKind,
      detail,
    };
  }
}

/**
 * `google.protobuf.Struct` → 普通对象。
 *
 * proto-loader 不替我们把 Well-Known Type 摊平：一行回来是
 * `{ fields: { drug: { kind: 'stringValue', stringValue: 'Lepirudin' } } }`，
 * 而模型要的是 `{ drug: 'Lepirudin' }`。不摊平的话，每次查到的值都要模型自己
 * 逐层剥 `fields/kind/xxxValue`——它会照做几次，然后在答案里把结构也抄进去。
 *
 * 放在客户端边界而不是工具层：这是**传输编码**的翻译，和"结果怎么呈现给模型"
 * 是两件事；工具层不该知道 protobuf 长什么样。
 */
export function structToRecord(value: unknown): Record<string, unknown> {
  if (value == null || typeof value !== 'object') return {};
  const fields = (value as { fields?: unknown }).fields;
  if (fields == null || typeof fields !== 'object' || Array.isArray(fields)) {
    // 已经是摊平过的对象（`json: true` 生效时就是这种形态），原样返回。
    return value as Record<string, unknown>;
  }
  const record: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(
    fields as Record<string, unknown>,
  )) {
    record[key] = structValueToJson(entry);
  }
  return record;
}

/** 一个 `google.protobuf.Value` → 它的 JS 值。 */
function structValueToJson(value: unknown): unknown {
  if (value == null || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if ('nullValue' in record) return null;
  if (record['kind'] === 'numberValue' || 'numberValue' in record) {
    const number = record['numberValue'];
    return typeof number === 'number' ? number : Number(number);
  }
  if (record['kind'] === 'boolValue' || 'boolValue' in record) {
    return record['boolValue'] === true || record['boolValue'] === 'true';
  }
  if (record['kind'] === 'stringValue' || 'stringValue' in record) {
    const text = record['stringValue'];
    return typeof text === 'string' ? text : String(text);
  }
  if (record['structValue'] != null)
    return structToRecord(record['structValue']);
  if (record['listValue'] != null) {
    const values = (record['listValue'] as { values?: unknown }).values;
    return Array.isArray(values) ? values.map(structValueToJson) : [];
  }
  return null;
}

function asServiceError(error: unknown): grpc.ServiceError | null {
  if (error == null || typeof error !== 'object') return null;
  const candidate = error as { code?: unknown };
  return typeof candidate.code === 'number'
    ? (error as grpc.ServiceError)
    : null;
}

/**
 * 从 `grpc-status-details-bin` 里取出 `ErrorInfo.reason`。
 *
 * 这里刻意手写最小解析而不是引一个 protobuf 运行时：字段号由
 * `google/rpc/error_details.proto` 固定（reason = 1, domain = 2），只读一个
 * 字符串字段不值得多一个依赖；一旦要读 metadata/其他 detail，就换成生成代码。
 */
function readErrorInfoReason(
  error: grpc.ServiceError,
): HypergraphErrorReason | null {
  const raw = error.metadata.get('grpc-status-details-bin');
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const first = raw[0];
  if (typeof first === 'string') {
    return decodeErrorInfoReason(Buffer.from(first, 'base64'));
  }
  if (Buffer.isBuffer(first)) return decodeErrorInfoReason(first);
  return null;
}

function decodeErrorInfoReason(buffer: Buffer): HypergraphErrorReason | null {
  const known = new Set<string>(HYPERGRAPH_ERROR_REASONS);
  for (const candidate of extractStrings(buffer)) {
    if (known.has(candidate)) return candidate as HypergraphErrorReason;
  }
  return null;
}

/** 粗粒度提取长度前缀字段里的可打印字符串；只用于读取 reason 这种短枚举。 */
function extractStrings(buffer: Buffer): string[] {
  const found: string[] = [];
  for (let index = 0; index < buffer.length; index += 1) {
    const length = buffer[index];
    if (length === undefined || length < 4 || length > 63) continue;
    const start = index + 1;
    if (start + length > buffer.length) continue;
    const text = buffer.subarray(start, start + length).toString('utf8');
    if (/^[A-Z][A-Z0-9_]*[A-Z0-9]$/.test(text)) found.push(text);
  }
  return found;
}
