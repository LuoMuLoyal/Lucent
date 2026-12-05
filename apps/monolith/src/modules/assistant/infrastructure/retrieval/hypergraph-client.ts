import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * 错误按 gRPC 自己的模型传递（AIP-193）：失败时调用抛出 `ServiceError`，其中
 * `code` 是 canonical 状态码，`grpc-status-details-bin` 里是 `google.rpc.Status`
 * 及其 `ErrorInfo`（reason/domain/metadata）。本客户端只做两件事：把状态码与
 * reason 解出来，交给工具层判断「能否回喂模型重写」。
 */

/** 与服务端 ErrorInfo.reason 同名的取值；domain 固定为服务名。 */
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

/** `ErrorInfo.domain`：AIP-193 要求的全局唯一域。 */
export const HYPERGRAPH_ERROR_DOMAIN = 'lucent.knowledge-hypergraph';

export interface HypergraphQueryReply {
  readonly columns: readonly string[];
  readonly rows: readonly Record<string, unknown>[];
  readonly evidence: readonly Record<string, unknown>[];
  readonly truncated: boolean;
  readonly elapsedMs: number;
}

/** 传输层失败：`code` 是 canonical 状态码，`reason` 来自 ErrorInfo（可能缺省）。 */
export class HypergraphCallError extends Error {
  constructor(
    readonly code: grpc.status,
    readonly reason: HypergraphErrorReason | null,
    message: string,
    readonly metadata: grpc.Metadata,
  ) {
    super(message);
    this.name = 'HypergraphCallError';
  }

  /** 只有「请求本身可改写」的失败值得回喂模型；基础设施失败不算。 */
  get retryable(): boolean {
    return (
      this.code === grpc.status.INVALID_ARGUMENT ||
      this.code === grpc.status.PERMISSION_DENIED ||
      this.code === grpc.status.UNIMPLEMENTED
    );
  }
}

interface LoadedQueryReply {
  columns?: readonly string[];
  rows?: readonly Record<string, unknown>[];
  evidence?: readonly Record<string, unknown>[];
  truncated?: boolean;
  elapsed_ms?: number;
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
    callback: (error: grpc.ServiceError | null, reply?: unknown) => void,
  ): void;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTRACT_ROOT = resolve(
  HERE,
  '../../../../../../..',
  'packages/contracts/proto',
);

@Injectable()
export class HypergraphClient {
  private readonly logger = new Logger(HypergraphClient.name);
  private client: LoadedClient | null = null;

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  private enabled(): boolean {
    return this.config.get<string>('HYPERGRAPH_ENABLED') === 'true';
  }

  private ensureClient(): LoadedClient {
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
    const target =
      this.config.get<string>('HYPERGRAPH_GRPC_TARGET') ?? 'hypergraph:1730';
    this.client = new loaded.knowledge_hypergraph.v1.KnowledgeHypergraph(
      target,
      grpc.credentials.createInsecure(),
    );
    return this.client;
  }

  /**
   * 执行一条只读 TypeQL。成功返回报文；失败抛 `HypergraphCallError`，因为
   * 「调用失败」本来就是异常路径 —— 用返回值表示失败只是在 REST 习惯里打转。
   */
  async query(input: {
    typeql: string;
    params?: Record<string, string>;
    limit?: number;
  }): Promise<HypergraphQueryReply> {
    if (!this.enabled()) {
      throw new HypergraphCallError(
        grpc.status.UNAVAILABLE,
        'STORE_UNAVAILABLE',
        '知识超图谱未启用（HYPERGRAPH_ENABLED）',
        new grpc.Metadata(),
      );
    }
    const timeoutMs = this.config.get<number>('HYPERGRAPH_TIMEOUT_MS') ?? 25000;
    const metadata = new grpc.Metadata();
    const token = this.config.get<string>('HYPERGRAPH_API_TOKEN');
    if (token) metadata.set('authorization', `Bearer ${token}`);

    const reply = await new Promise<LoadedQueryReply>(
      (resolveReply, reject) => {
        this.ensureClient().Query(
          {
            typeql: input.typeql,
            params: input.params ?? {},
            limit: input.limit ?? 0,
          },
          metadata,
          { deadline: Date.now() + timeoutMs },
          (error, message) => {
            if (error) {
              reject(this.failure(error));
              return;
            }
            resolveReply(message ?? {});
          },
        );
      },
    );

    return {
      columns: reply.columns ?? [],
      rows: reply.rows ?? [],
      evidence: reply.evidence ?? [],
      truncated: reply.truncated ?? false,
      elapsedMs: reply.elapsed_ms ?? 0,
    };
  }

  /** 把 gRPC 的失败翻译成带 reason 的异常；不改变状态码本身。 */
  private failure(error: grpc.ServiceError): HypergraphCallError {
    const details = error.metadata.get('grpc-status-details-bin');
    const raw =
      Array.isArray(details) && details.length > 0 ? details[0] : undefined;
    const reason =
      typeof raw === 'string'
        ? decodeErrorInfoReason(Buffer.from(raw, 'base64'))
        : null;
    if (!reason) {
      this.logger.warn(
        `hypergraph call failed (${String(error.code)}): ${error.details}`,
      );
    }
    return new HypergraphCallError(
      error.code,
      reason,
      error.details,
      error.metadata,
    );
  }
}

/**
 * 从 `grpc-status-details-bin` 里取出 `ErrorInfo.reason`。
 *
 * 这里刻意手写最小解析而不是引一个 protobuf 运行时：字段号由
 * `google/rpc/error_details.proto` 固定（reason = 1, domain = 2），只读一个
 * 字符串字段不值得多一个依赖；一旦要读 metadata/其他 detail，就换成生成代码。
 */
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
