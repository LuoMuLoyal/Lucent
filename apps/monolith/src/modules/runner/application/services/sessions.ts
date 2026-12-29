import { Injectable, Logger } from '@nestjs/common';
import { WebSocket } from 'ws';
import type { RunnerPermissionTier } from '../../domain/device.js';

const WS_CLOSE_REPLACED_CODE = 4000;

export type RunnerMemoryMode = 'none' | 'local' | 'mem0' | 'both';

export type RunnerSession = {
  deviceId: string;
  userId: string;
  permissionTier: RunnerPermissionTier;
  approvedCapabilities: string[];
  /** Advertised on hello; defaults to both when omitted. */
  memoryMode: RunnerMemoryMode;
  socket: WebSocket;
  connectedAt: Date;
  lastPongAt: Date;
};

export function parseMemoryMode(value: unknown): RunnerMemoryMode {
  if (
    value === 'none' ||
    value === 'local' ||
    value === 'mem0' ||
    value === 'both'
  ) {
    return value;
  }
  return 'both';
}

/**
 * In-process session map (OpenClaw node connection table posture).
 * Multi-instance sticky + Redis pubsub lands in a later slice.
 */
@Injectable()
export class RunnerSessions {
  private readonly logger = new Logger(RunnerSessions.name);
  private readonly byDevice = new Map<string, RunnerSession>();

  attach(session: RunnerSession): void {
    const previous = this.byDevice.get(session.deviceId);
    if (previous && previous.socket !== session.socket) {
      try {
        previous.socket.close(WS_CLOSE_REPLACED_CODE, 'replaced');
      } catch (error: unknown) {
        this.logger.warn(
          `failed to close replaced session: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    this.byDevice.set(session.deviceId, session);
  }

  detach(deviceId: string, socket: WebSocket): void {
    const current = this.byDevice.get(deviceId);
    if (current?.socket === socket) {
      this.byDevice.delete(deviceId);
    }
  }

  get(deviceId: string): RunnerSession | undefined {
    return this.byDevice.get(deviceId);
  }

  listForUser(userId: string): RunnerSession[] {
    return [...this.byDevice.values()].filter(
      (session) => session.userId === userId,
    );
  }

  onlineDeviceIds(): string[] {
    return [...this.byDevice.keys()];
  }

  sendJson(deviceId: string, frame: unknown): boolean {
    const session = this.byDevice.get(deviceId);
    if (!session || session.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    session.socket.send(JSON.stringify(frame));
    return true;
  }

  markPong(deviceId: string, at: Date): void {
    const session = this.byDevice.get(deviceId);
    if (session) {
      session.lastPongAt = at;
    }
  }
}
