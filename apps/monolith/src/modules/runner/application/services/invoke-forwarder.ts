import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import type { InboundInvokeResult } from '../../adapters/ws/parse-frame.js';
import { RunnerStore } from '../ports/device-store.js';
import { RunnerSessions } from './sessions.js';
import { RunnerStickyRouting } from './sticky-routing.js';

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 10 * 60_000;

export type InvokeResultView = {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
};

type Pending = {
  deviceId: string;
  resolve: (value: InvokeResultView) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

function offline(): DomainFailure {
  return createDomainFailure({
    kind: 'dependency',
    code: 'DEPENDENCY_UNAVAILABLE',
    detail: 'runner device is offline',
    retryable: true,
  });
}

function timedOut(): DomainFailure {
  return createDomainFailure({
    kind: 'dependency',
    code: 'DEPENDENCY_TIMEOUT',
    detail: 'runner invoke timed out',
    retryable: true,
  });
}

function missing(): DomainFailure {
  return createDomainFailure({ kind: 'not_found', code: 'RESOURCE_NOT_FOUND' });
}

function forbidden(detail: string): DomainFailure {
  return createDomainFailure({
    kind: 'authorization',
    code: 'FORBIDDEN',
    detail,
  });
}

function validation(detail: string): DomainFailure {
  return createDomainFailure({
    kind: 'validation',
    code: 'VALIDATION_FAILED',
    detail,
  });
}

/**
 * Correlates gateway → runner `invoke` with runner → gateway `invoke.result`.
 * In-process only; Redis sticky lands later.
 */
@Injectable()
export class InvokeForwarder {
  private readonly logger = new Logger(InvokeForwarder.name);
  private readonly pending = new Map<string, Pending>();

  constructor(
    private readonly store: RunnerStore,
    private readonly sessions: RunnerSessions,
    @Inject(forwardRef(() => RunnerStickyRouting))
    private readonly sticky: RunnerStickyRouting,
  ) {}

  invoke(input: {
    userId: string;
    deviceId: string;
    command: string;
    params?: Record<string, unknown>;
    timeoutMs?: number;
  }): ResultAsync<InvokeResultView, DomainFailure> {
    const command = input.command.trim();
    if (!command) {
      return errAsync(validation('command is required'));
    }
    let timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return errAsync(validation('timeoutMs must be a positive number'));
    }
    if (timeoutMs > MAX_TIMEOUT_MS) {
      timeoutMs = MAX_TIMEOUT_MS;
    }

    return fromPromise(
      this.store.findDeviceForUser(input.userId, input.deviceId),
      (error: unknown): never => {
        throw error;
      },
    ).andThen((device) => {
      if (!device || device.revokedAt) {
        return errAsync(missing());
      }
      if (!device.approvedCapabilities.includes(command)) {
        return errAsync(
          forbidden(`capability ${command} is not approved for this runner`),
        );
      }
      const session = this.sessions.get(input.deviceId);
      const params = input.params ?? {};
      if (session && session.socket.readyState === session.socket.OPEN) {
        const id = randomUUID();
        const frame = {
          type: 'invoke' as const,
          id,
          command,
          params,
        };
        return fromPromise(
          this.awaitResult(input.deviceId, id, frame, timeoutMs),
          mapInvokeError,
        );
      }

      return fromPromise(
        this.sticky.forwardRemote({
          deviceId: input.deviceId,
          userId: input.userId,
          command,
          params,
          timeoutMs,
        }),
        mapInvokeError,
      ).andThen((remote) =>
        remote == null ? errAsync(offline()) : okAsync(remote),
      );
    });
  }

  settleResult(deviceId: string, frame: InboundInvokeResult): void {
    const pending = this.pending.get(frame.id);
    if (!pending || pending.deviceId !== deviceId) {
      this.logger.debug(
        `orphan invoke.result id=${frame.id} device=${deviceId}`,
      );
      return;
    }
    clearTimeout(pending.timer);
    this.pending.delete(frame.id);
    const view: InvokeResultView = {
      id: frame.id,
      ok: frame.ok,
    };
    if ('result' in frame) view.result = frame.result;
    if (frame.error) view.error = frame.error;
    pending.resolve(view);
  }

  cancelDevice(deviceId: string, reason: DomainFailure = offline()): void {
    for (const [id, pending] of this.pending) {
      if (pending.deviceId !== deviceId) continue;
      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.reject(new DomainFailureException(reason));
    }
  }

  private awaitResult(
    deviceId: string,
    id: string,
    frame: {
      type: 'invoke';
      id: string;
      command: string;
      params: Record<string, unknown>;
    },
    timeoutMs: number,
  ): Promise<InvokeResultView> {
    return new Promise<InvokeResultView>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new DomainFailureException(timedOut()));
      }, timeoutMs);

      this.pending.set(id, {
        deviceId,
        resolve,
        reject,
        timer,
      });

      const sent = this.sessions.sendJson(deviceId, frame);
      if (!sent) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new DomainFailureException(offline()));
      }
    });
  }
}

function mapInvokeError(error: unknown): DomainFailure {
  if (error instanceof DomainFailureException) {
    return error.failure;
  }
  return createDomainFailure({
    kind: 'internal',
    code: 'INTERNAL_ERROR',
    detail: error instanceof Error ? error.message : String(error),
    cause: error,
  });
}
