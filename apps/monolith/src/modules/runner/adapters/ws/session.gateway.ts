import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { currentWorkerMode } from '../../../../common/queue/worker-role.js';
import { RUNNER_CLOSE_CODE } from '../../domain/close-codes.js';
import { RUNNER_WS_PROTOCOL } from '../../domain/protocol.js';
import { RunnerRegistry } from '../../application/services/device-registry.js';
import { InvokeForwarder } from '../../application/services/invoke-forwarder.js';
import { RunnerSessions } from '../../application/services/sessions.js';
import { RunnerStickyRouting } from '../../application/services/sticky-routing.js';
import { parseMemoryMode } from '../../application/services/sessions.js';
import { helloOkFrame, parseInboundFrame } from './parse-frame.js';

const MAX_FRAME_BYTES = 1 * 1024 * 1024;
const WS_PATH = '/api/v1/runners/ws';

function rawDataToString(data: RawData): string {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  return Buffer.from(data).toString('utf8');
}

type SocketState = {
  authedDeviceId: string | null;
};

/**
 * Outbound-runner WebSocket gateway.
 * Protocol shape follows OpenClaw node↔gateway hello/invoke; close codes
 * borrow Orca relay numeric ranges. Path is Lucent-owned.
 */
@Injectable()
export class RunnerWsGateway implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RunnerWsGateway.name);
  private wss: WebSocketServer | null = null;

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly registry: RunnerRegistry,
    private readonly sessions: RunnerSessions,
    private readonly invokeForwarder: InvokeForwarder,
    private readonly sticky: RunnerStickyRouting,
  ) {}

  onModuleInit(): void {
    if (currentWorkerMode() === 'worker') {
      this.logger.log('Runner WS gateway skipped in worker mode');
      return;
    }
    const httpServer = this.httpAdapterHost.httpAdapter.getHttpServer() as
      HttpServer | undefined;
    if (!httpServer) {
      this.logger.warn('Runner WS gateway skipped: HTTP server unavailable');
      return;
    }
    this.wss = new WebSocketServer({
      server: httpServer,
      path: WS_PATH,
      maxPayload: MAX_FRAME_BYTES,
    });
    this.wss.on('connection', (socket) => {
      this.handleConnection(socket);
    });
    this.logger.log(
      `Runner WS listening on ${WS_PATH} (${RUNNER_WS_PROTOCOL})`,
    );
  }

  onModuleDestroy(): void {
    for (const client of this.wss?.clients ?? []) {
      try {
        client.close(RUNNER_CLOSE_CODE.DRAINING, 'draining');
      } catch {
        this.logger.debug('runner ws drain close raced with peer disconnect');
      }
    }
    this.wss?.close();
    this.wss = null;
  }

  private handleConnection(socket: WebSocket): void {
    const state: SocketState = { authedDeviceId: null };
    socket.on('message', (data, isBinary) => {
      void this.onMessage(socket, state, data, isBinary);
    });
    socket.on('close', () => {
      if (state.authedDeviceId) {
        this.sessions.detach(state.authedDeviceId, socket);
        this.invokeForwarder.cancelDevice(state.authedDeviceId);
        void this.sticky.markOffline(state.authedDeviceId);
      }
    });
    socket.on('error', (error) => {
      this.logger.warn(
        `runner ws error: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  private async onMessage(
    socket: WebSocket,
    state: SocketState,
    data: RawData,
    isBinary: boolean,
  ): Promise<void> {
    if (isBinary) {
      socket.close(
        RUNNER_CLOSE_CODE.PROTOCOL_ERROR,
        'binary frames unsupported',
      );
      return;
    }
    const raw = rawDataToString(data);
    if (Buffer.byteLength(raw, 'utf8') > MAX_FRAME_BYTES) {
      socket.close(RUNNER_CLOSE_CODE.LIMIT_EXCEEDED, 'frame too large');
      return;
    }
    const frame = parseInboundFrame(raw);
    if (!frame) {
      socket.close(RUNNER_CLOSE_CODE.PROTOCOL_ERROR, 'invalid frame');
      return;
    }

    if (frame.type === 'hello') {
      await this.handleHello(socket, state, frame);
      return;
    }
    if (!state.authedDeviceId) {
      socket.close(RUNNER_CLOSE_CODE.BAD_CREDENTIAL, 'hello required');
      return;
    }
    switch (frame.type) {
      case 'ping':
        socket.send(JSON.stringify({ type: 'pong', ts: frame.ts }));
        // Runner heartbeats are ping→pong; refresh sticky/presence TTL here
        // (pong from the device is rare — Lucent does not initiate ping).
        this.refreshPresence(state.authedDeviceId);
        return;
      case 'pong':
        this.sessions.markPong(state.authedDeviceId, new Date());
        this.refreshPresence(state.authedDeviceId);
        return;
      case 'invoke.result': {
        this.invokeForwarder.settleResult(state.authedDeviceId, frame);
        const view = {
          id: frame.id,
          ok: frame.ok,
          ...(frame.result !== undefined ? { result: frame.result } : {}),
          ...(frame.error ? { error: frame.error } : {}),
        };
        this.sticky.settleRemoteInvoke(state.authedDeviceId, view);
        return;
      }
      default: {
        const _exhaustive: never = frame;
        return _exhaustive;
      }
    }
  }

  private async handleHello(
    socket: WebSocket,
    state: SocketState,
    frame: {
      deviceId: string;
      deviceToken: string;
      capabilities: string[];
      memoryMode?: string;
    },
  ): Promise<void> {
    const auth = await this.registry.authenticateDevice(frame.deviceToken);
    if (auth.isErr()) {
      socket.close(RUNNER_CLOSE_CODE.BAD_CREDENTIAL, 'invalid device token');
      return;
    }
    const device = auth.value;
    if (device.id !== frame.deviceId) {
      socket.close(RUNNER_CLOSE_CODE.BAD_CREDENTIAL, 'device id mismatch');
      return;
    }
    state.authedDeviceId = device.id;
    const now = new Date();
    // Lucent-stored prefs win for assistant assembly; hello.ok pushes them to the runner.
    const memoryMode = parseMemoryMode(device.memoryMode);
    this.sessions.attach({
      deviceId: device.id,
      userId: device.userId,
      permissionTier: device.permissionTier,
      approvedCapabilities: device.approvedCapabilities,
      memoryMode,
      socket,
      connectedAt: now,
      lastPongAt: now,
    });
    void this.sticky.markOnline(device.id, {
      userId: device.userId,
      permissionTier: device.permissionTier,
      approvedCapabilities: device.approvedCapabilities,
      memoryMode,
    });
    socket.send(
      JSON.stringify(
        helloOkFrame({
          approvedCapabilities: device.approvedCapabilities,
          permissionTier: device.permissionTier,
          memoryMode,
          workspacePack: device.workspacePack,
        }),
      ),
    );
  }

  /** Refresh route + presence TTL; re-seed meta from the local session. */
  private refreshPresence(deviceId: string): void {
    const session = this.sessions.get(deviceId);
    if (session == null) {
      void this.sticky.markOnline(deviceId);
      return;
    }
    void this.sticky.markOnline(deviceId, {
      userId: session.userId,
      permissionTier: session.permissionTier,
      approvedCapabilities: session.approvedCapabilities,
      memoryMode: session.memoryMode,
    });
  }
}
