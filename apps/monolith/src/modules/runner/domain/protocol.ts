/**
 * Outbound runner ↔ Lucent gateway frame shapes (WebSocket).
 * Keep in sync with apps/runner when the WSS slice lands.
 * Inspired by OpenClaw node.invoke / node event frames — Lucent-owned JSON.
 */

export const RUNNER_WS_PROTOCOL = 'lucent.runner.v1';

export type RunnerHelloFrame = {
  type: 'hello';
  protocolVersion: number;
  deviceId: string;
  /** Device token; gateway hashes and looks up RunnerDevice. */
  deviceToken: string;
  capabilities: string[];
};

export type RunnerHelloOkFrame = {
  type: 'hello.ok';
  approvedCapabilities: string[];
  permissionTier: 'full' | 'ask' | 'restricted';
  memoryMode: 'none' | 'local' | 'mem0' | 'both';
  workspacePack: 'openclaw' | 'minimal' | 'none';
};

export type RunnerInvokeFrame = {
  type: 'invoke';
  id: string;
  command: string;
  params: Record<string, unknown>;
};

export type RunnerInvokeResultFrame = {
  type: 'invoke.result';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
};

export type RunnerPingFrame = { type: 'ping'; ts: number };
export type RunnerPongFrame = { type: 'pong'; ts: number };
