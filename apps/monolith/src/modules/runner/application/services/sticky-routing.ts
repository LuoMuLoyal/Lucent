import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { RedisService } from '../../../../common/redis/redis.service.js';
import {
  createDomainFailure,
  type DomainFailureCode,
} from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import type { InvokeResultView } from './invoke-forwarder.js';
import { RunnerSessions } from './sessions.js';
import { WebSocket } from 'ws';

const ROUTE_TTL_SECONDS = 90;
const BUS_CHANNEL = 'lucent:runner:bus';
const REPLY_PREFIX = 'lucent:runner:reply:';

export type RunnerOnlinePresence = {
  deviceId: string;
  userId: string;
  instanceId: string;
  permissionTier: string;
  approvedCapabilities: string[];
  memoryMode: string;
};

type BusInvokeMessage = {
  kind: 'invoke';
  requestId: string;
  deviceId: string;
  userId: string;
  command: string;
  params: Record<string, unknown>;
  timeoutMs: number;
  replyChannel: string;
  originInstance: string;
};

type BusResultMessage =
  | {
      kind: 'result';
      requestId: string;
      ok: true;
      result: InvokeResultView;
    }
  | {
      kind: 'result';
      requestId: string;
      ok: false;
      error: { code: string; message: string; detail?: string };
    };

/**
 * Multi-instance sticky routing via Redis (ioredis SETEX + PUBLISH/SUBSCRIBE).
 * Local sessions still win; Redis only bridges when the device is on another pod.
 */
@Injectable()
export class RunnerStickyRouting implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RunnerStickyRouting.name);
  readonly instanceId = randomUUID();
  private subscriber: Redis | null = null;
  private readonly localHandlers = new Map<
    string,
    {
      resolve: (value: InvokeResultView) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  constructor(
    private readonly redis: RedisService,
    private readonly sessions: RunnerSessions,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.redis.isAvailable) {
      this.logger.log('Runner sticky routing idle (Redis unavailable)');
      return;
    }
    try {
      this.subscriber = await this.redis.duplicateSubscriber();
      await this.subscriber.subscribe(BUS_CHANNEL);
      this.subscriber.on('message', (channel, raw) => {
        void this.onBusMessage(channel, raw);
      });
      this.logger.log(
        `Runner sticky routing subscribed instance=${this.instanceId}`,
      );
    } catch (error: unknown) {
      this.logger.error(
        `Failed to start sticky subscriber: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      this.subscriber = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const [id, pending] of this.localHandlers) {
      clearTimeout(pending.timer);
      this.localHandlers.delete(id);
      pending.reject(
        new DomainFailureException(
          createDomainFailure({
            kind: 'dependency',
            code: 'DEPENDENCY_UNAVAILABLE',
            detail: 'runner sticky routing shutting down',
            retryable: true,
          }),
        ),
      );
    }
    if (this.subscriber) {
      try {
        await this.subscriber.unsubscribe(BUS_CHANNEL);
        await this.subscriber.quit();
      } catch (error: unknown) {
        this.logger.warn(
          `sticky subscriber quit failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      this.subscriber = null;
    }
  }

  /**
   * Sticky route + online presence. Pass `meta` on hello so other pods can
   * list the device; ping/pong may call with deviceId only to refresh TTL.
   */
  async markOnline(
    deviceId: string,
    meta?: Omit<RunnerOnlinePresence, 'deviceId' | 'instanceId'> &
      Partial<Pick<RunnerOnlinePresence, 'instanceId'>>,
  ): Promise<void> {
    if (!this.redis.isAvailable) return;
    try {
      await this.redis.setex(
        this.routeKey(deviceId),
        ROUTE_TTL_SECONDS,
        this.instanceId,
      );
      const existing = await this.readPresence(deviceId);
      const local = this.sessions.get(deviceId);
      const next: RunnerOnlinePresence = {
        deviceId,
        userId: meta?.userId ?? existing?.userId ?? local?.userId ?? '',
        instanceId: this.instanceId,
        permissionTier:
          meta?.permissionTier ??
          existing?.permissionTier ??
          local?.permissionTier ??
          'ask',
        approvedCapabilities:
          meta?.approvedCapabilities ??
          existing?.approvedCapabilities ??
          local?.approvedCapabilities ??
          [],
        memoryMode:
          meta?.memoryMode ??
          existing?.memoryMode ??
          local?.memoryMode ??
          'both',
      };
      if (!next.userId) return;
      await this.redis.setex(
        this.onlineKey(deviceId),
        ROUTE_TTL_SECONDS,
        JSON.stringify(next),
      );
      await this.redis.sadd(this.onlineUserKey(next.userId), deviceId);
      await this.redis.expire(
        this.onlineUserKey(next.userId),
        ROUTE_TTL_SECONDS,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `sticky markOnline failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async markOffline(deviceId: string): Promise<void> {
    if (!this.redis.isAvailable) return;
    try {
      const current = await this.redis.get(this.routeKey(deviceId));
      if (current === this.instanceId) {
        await this.redis.del(this.routeKey(deviceId));
      }
      const presence = await this.readPresence(deviceId);
      await this.redis.del(this.onlineKey(deviceId));
      if (presence?.userId) {
        await this.redis.srem(this.onlineUserKey(presence.userId), deviceId);
      }
    } catch (error: unknown) {
      this.logger.warn(
        `sticky markOffline failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async isOnline(deviceId: string): Promise<boolean> {
    if (this.sessions.get(deviceId)) return true;
    if (!this.redis.isAvailable) return false;
    try {
      const route = await this.redis.get(this.routeKey(deviceId));
      if (route) return true;
      return (await this.redis.get(this.onlineKey(deviceId))) != null;
    } catch (error: unknown) {
      this.logger.warn(
        `isOnline failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }

  async listOnlineForUser(userId: string): Promise<RunnerOnlinePresence[]> {
    const local: RunnerOnlinePresence[] = this.sessions
      .listForUser(userId)
      .map((session) => ({
        deviceId: session.deviceId,
        userId: session.userId,
        instanceId: this.instanceId,
        permissionTier: session.permissionTier,
        approvedCapabilities: session.approvedCapabilities,
        memoryMode: session.memoryMode,
      }));
    const byId = new Map<string, RunnerOnlinePresence>(
      local.map((row) => [row.deviceId, row]),
    );
    if (!this.redis.isAvailable) return [...byId.values()];
    try {
      const ids = await this.redis.smembers(this.onlineUserKey(userId));
      for (const deviceId of ids) {
        if (byId.has(deviceId)) continue;
        const presence = await this.readPresence(deviceId);
        if (presence && presence.userId === userId) {
          byId.set(deviceId, presence);
        }
      }
    } catch (error: unknown) {
      this.logger.warn(
        `listOnlineForUser failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    return [...byId.values()];
  }

  private onlineKey(deviceId: string): string {
    return `lucent:runner:online:${deviceId}`;
  }

  private onlineUserKey(userId: string): string {
    return `lucent:runner:online:user:${userId}`;
  }

  private async readPresence(
    deviceId: string,
  ): Promise<RunnerOnlinePresence | null> {
    if (!this.redis.isAvailable) return null;
    try {
      const raw = await this.redis.get(this.onlineKey(deviceId));
      if (!raw) return null;
      return JSON.parse(raw) as RunnerOnlinePresence;
    } catch (error: unknown) {
      this.logger.warn(
        `readPresence failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private routeKey(deviceId: string): string {
    return `lucent:runner:route:${deviceId}`;
  }

  /**
   * When the device is not local, forward invoke over Redis bus and wait for reply.
   * Returns null when Redis is down or no remote owner — caller treats as offline.
   */
  async forwardRemote(input: {
    deviceId: string;
    userId: string;
    command: string;
    params: Record<string, unknown>;
    timeoutMs: number;
  }): Promise<InvokeResultView | null> {
    if (!this.redis.isAvailable || this.subscriber == null) {
      return null;
    }
    let owner: string | null;
    try {
      owner = await this.redis.get(this.routeKey(input.deviceId));
    } catch (error: unknown) {
      this.logger.warn(
        `sticky route lookup failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
    if (!owner || owner === this.instanceId) {
      return null;
    }

    const requestId = randomUUID();
    const replyChannel = `${REPLY_PREFIX}${requestId}`;
    const message: BusInvokeMessage = {
      kind: 'invoke',
      requestId,
      deviceId: input.deviceId,
      userId: input.userId,
      command: input.command,
      params: input.params,
      timeoutMs: input.timeoutMs,
      replyChannel,
      originInstance: this.instanceId,
    };

    await this.subscriber.subscribe(replyChannel);
    try {
      const result = await new Promise<InvokeResultView>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.localHandlers.delete(requestId);
          reject(
            new DomainFailureException(
              createDomainFailure({
                kind: 'dependency',
                code: 'DEPENDENCY_TIMEOUT',
                detail: 'remote runner invoke timed out',
                retryable: true,
              }),
            ),
          );
        }, input.timeoutMs);

        this.localHandlers.set(requestId, { resolve, reject, timer });
        void this.redis
          .publish(BUS_CHANNEL, JSON.stringify(message))
          .catch((error: unknown) => {
            clearTimeout(timer);
            this.localHandlers.delete(requestId);
            reject(error instanceof Error ? error : new Error(String(error)));
          });
      });
      return result;
    } finally {
      try {
        await this.subscriber.unsubscribe(replyChannel);
      } catch (error: unknown) {
        this.logger.debug(
          `unsubscribe ${replyChannel} raced: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  private async onBusMessage(channel: string, raw: string): Promise<void> {
    if (channel === BUS_CHANNEL) {
      await this.handleBusInvoke(raw);
      return;
    }
    if (channel.startsWith(REPLY_PREFIX)) {
      this.handleBusReply(raw);
    }
  }

  private async handleBusInvoke(raw: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (error: unknown) {
      this.logger.debug(
        `sticky bus invoke JSON ignored: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    if (!isBusInvokeMessage(parsed)) {
      return;
    }
    const message = parsed;
    if (message.originInstance === this.instanceId) {
      return;
    }
    const session = this.sessions.get(message.deviceId);
    if (!session || session.socket.readyState !== WebSocket.OPEN) {
      return;
    }
    // Owning instance executes via local socket; reply on the request's channel.
    const id = message.requestId;
    const frame = {
      type: 'invoke' as const,
      id,
      command: message.command,
      params: message.params,
    };
    const sent = this.sessions.sendJson(message.deviceId, frame);
    if (!sent) {
      await this.publishResult(message.replyChannel, {
        kind: 'result',
        requestId: id,
        ok: false,
        error: {
          code: 'DEPENDENCY_UNAVAILABLE',
          message: 'runner device disconnected during remote invoke',
        },
      });
      return;
    }

    // Result correlation for remote invokes reuses the same pending map on
    // InvokeForwarder — register a one-shot waiter here via sessions is not enough.
    // Instead, temporarily await settle through a dedicated pending on sticky.
    try {
      const view = await this.awaitLocalInvokeResult(
        message.deviceId,
        id,
        message.timeoutMs,
      );
      await this.publishResult(message.replyChannel, {
        kind: 'result',
        requestId: id,
        ok: true,
        result: view,
      });
    } catch (error: unknown) {
      this.logger.warn(
        `sticky owned invoke failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      const failure =
        error instanceof DomainFailureException
          ? error.failure
          : createDomainFailure({
              kind: 'internal',
              code: 'INTERNAL_ERROR',
              detail: error instanceof Error ? error.message : String(error),
            });
      await this.publishResult(message.replyChannel, {
        kind: 'result',
        requestId: id,
        ok: false,
        error: {
          code: failure.code,
          message: failure.detail ?? failure.code,
        },
      });
    }
  }

  private handleBusReply(raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (error: unknown) {
      this.logger.debug(
        `sticky bus reply JSON ignored: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    if (!isBusResultMessage(parsed)) return;
    const message = parsed;
    const pending = this.localHandlers.get(message.requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.localHandlers.delete(message.requestId);
    if (message.ok) {
      pending.resolve(message.result);
      return;
    }
    const code = remoteFailureCode(message.error.code);
    pending.reject(
      new DomainFailureException(
        createDomainFailure({
          kind: 'dependency',
          code,
          detail: message.error.message,
          retryable: true,
        }),
      ),
    );
  }

  private async publishResult(
    channel: string,
    message: BusResultMessage,
  ): Promise<void> {
    try {
      await this.redis.publish(channel, JSON.stringify(message));
    } catch (error: unknown) {
      this.logger.warn(
        `sticky publish result failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Wait for invoke.result on the owning instance. Wired from gateway via
   * {@link settleRemoteInvoke}.
   */
  private readonly remotePending = new Map<
    string,
    {
      resolve: (value: InvokeResultView) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  settleRemoteInvoke(_deviceId: string, view: InvokeResultView): void {
    const pending = this.remotePending.get(view.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.remotePending.delete(view.id);
    pending.resolve(view);
  }

  private awaitLocalInvokeResult(
    _deviceId: string,
    id: string,
    timeoutMs: number,
  ): Promise<InvokeResultView> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.remotePending.delete(id);
        reject(
          new DomainFailureException(
            createDomainFailure({
              kind: 'dependency',
              code: 'DEPENDENCY_TIMEOUT',
              detail: 'local runner did not return invoke.result',
              retryable: true,
            }),
          ),
        );
      }, timeoutMs);
      this.remotePending.set(id, { resolve, reject, timer });
    });
  }
}

function remoteFailureCode(code: string): DomainFailureCode {
  if (
    code === 'DEPENDENCY_TIMEOUT' ||
    code === 'DEPENDENCY_UNAVAILABLE' ||
    code === 'DEPENDENCY_BAD_GATEWAY' ||
    code === 'INTERNAL_ERROR'
  ) {
    return code;
  }
  return 'DEPENDENCY_UNAVAILABLE';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function isBusInvokeMessage(value: unknown): value is BusInvokeMessage {
  if (!isRecord(value) || value['kind'] !== 'invoke') return false;
  return (
    typeof value['requestId'] === 'string' &&
    typeof value['deviceId'] === 'string' &&
    typeof value['command'] === 'string' &&
    typeof value['replyChannel'] === 'string' &&
    typeof value['originInstance'] === 'string' &&
    typeof value['timeoutMs'] === 'number'
  );
}

function isBusResultMessage(value: unknown): value is BusResultMessage {
  if (!isRecord(value) || value['kind'] !== 'result') return false;
  return (
    typeof value['requestId'] === 'string' && typeof value['ok'] === 'boolean'
  );
}
