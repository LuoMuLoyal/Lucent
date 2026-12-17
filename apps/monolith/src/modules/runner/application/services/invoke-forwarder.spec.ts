import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { MemoryRunnerStore } from '../testing/memory-device-store.js';
import { InvokeForwarder } from './invoke-forwarder.js';
import { RunnerSessions } from './sessions.js';
import type { RunnerStickyRouting } from './sticky-routing.js';

function stubSticky(): RunnerStickyRouting {
  return {
    forwardRemote: vi.fn().mockResolvedValue(null),
  } as unknown as RunnerStickyRouting;
}

function mockSocket(): WebSocket {
  return {
    readyState: WebSocket.OPEN,
    OPEN: WebSocket.OPEN,
    send: vi.fn(),
    close: vi.fn(),
  } as unknown as WebSocket;
}

describe('InvokeForwarder', () => {
  it('forwards invoke and resolves on invoke.result', async () => {
    const store = new MemoryRunnerStore();
    const sessions = new RunnerSessions();
    const forwarder = new InvokeForwarder(store, sessions, stubSticky());

    const device = await store.createDevice({
      userId: 'u1',
      displayName: 'desk',
      platform: 'windows',
      protocolVersion: 1,
      capabilities: ['dir.list'],
      approvedCapabilities: ['dir.list'],
      permissionTier: 'full',
      tokenHash: 'hash',
    });

    const socket = mockSocket();
    sessions.attach({
      deviceId: device.id,
      userId: 'u1',
      permissionTier: 'full',
      approvedCapabilities: ['dir.list'],
      memoryMode: 'both',
      socket,
      connectedAt: new Date(),
      lastPongAt: new Date(),
    });

    const pending = forwarder.invoke({
      userId: 'u1',
      deviceId: device.id,
      command: 'dir.list',
      params: { path: '.' },
    });

    await vi.waitFor(() => {
      expect(socket.send).toHaveBeenCalled();
    });
    const raw = (socket.send as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as
      string | undefined;
    expect(raw).toBeTruthy();
    const frame = JSON.parse(raw!) as { id: string; type: string };
    expect(frame.type).toBe('invoke');

    forwarder.settleResult(device.id, {
      type: 'invoke.result',
      id: frame.id,
      ok: true,
      result: { ok: true },
    });

    const result = await pending;
    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value.ok).toBe(true);
      expect(result.value.id).toBe(frame.id);
    }
  });

  it('rejects when capability is not approved', async () => {
    const store = new MemoryRunnerStore();
    const sessions = new RunnerSessions();
    const forwarder = new InvokeForwarder(store, sessions, stubSticky());
    const device = await store.createDevice({
      userId: 'u1',
      displayName: 'desk',
      platform: 'windows',
      protocolVersion: 1,
      capabilities: ['dir.list'],
      approvedCapabilities: ['dir.list'],
      permissionTier: 'ask',
      tokenHash: 'hash',
    });

    const result = await forwarder.invoke({
      userId: 'u1',
      deviceId: device.id,
      command: 'system.run',
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.code).toBe('FORBIDDEN');
    }
  });

  it('rejects when runner is offline', async () => {
    const store = new MemoryRunnerStore();
    const sessions = new RunnerSessions();
    const forwarder = new InvokeForwarder(store, sessions, stubSticky());
    const device = await store.createDevice({
      userId: 'u1',
      displayName: 'desk',
      platform: 'windows',
      protocolVersion: 1,
      capabilities: ['dir.list'],
      approvedCapabilities: ['dir.list'],
      permissionTier: 'full',
      tokenHash: 'hash',
    });

    const result = await forwarder.invoke({
      userId: 'u1',
      deviceId: device.id,
      command: 'dir.list',
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    }
  });
});
