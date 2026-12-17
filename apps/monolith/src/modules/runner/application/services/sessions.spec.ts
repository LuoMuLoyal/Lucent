import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { RunnerSessions } from './sessions.js';

function mockSocket(): WebSocket {
  return {
    readyState: WebSocket.OPEN,
    OPEN: WebSocket.OPEN,
    send: vi.fn(),
    close: vi.fn(),
  } as unknown as WebSocket;
}

describe('RunnerSessions', () => {
  it('replaces an existing session for the same device', () => {
    const sessions = new RunnerSessions();
    const first = mockSocket();
    const second = mockSocket();
    sessions.attach({
      deviceId: 'd1',
      userId: 'u1',
      permissionTier: 'ask',
      approvedCapabilities: [],
      memoryMode: 'both',
      socket: first,
      connectedAt: new Date(),
      lastPongAt: new Date(),
    });
    sessions.attach({
      deviceId: 'd1',
      userId: 'u1',
      permissionTier: 'ask',
      approvedCapabilities: ['dir.list'],
      memoryMode: 'both',
      socket: second,
      connectedAt: new Date(),
      lastPongAt: new Date(),
    });
    expect(first.close).toHaveBeenCalled();
    expect(sessions.get('d1')?.socket).toBe(second);
    expect(sessions.sendJson('d1', { type: 'ping', ts: 1 })).toBe(true);
    expect(second.send).toHaveBeenCalled();
  });
});
