import {
  RUNNER_PROTOCOL_VERSION,
  type RunnerPermissionTier,
} from '../../domain/device.js';

export type InboundHello = {
  type: 'hello';
  protocolVersion: number;
  deviceId: string;
  deviceToken: string;
  capabilities: string[];
  memoryMode?: string;
};

export type InboundPing = { type: 'ping'; ts: number };
export type InboundPong = { type: 'pong'; ts: number };
export type InboundInvokeResult = {
  type: 'invoke.result';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
};

export type InboundFrame =
  InboundHello | InboundPing | InboundPong | InboundInvokeResult;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function parseInboundFrame(raw: string): InboundFrame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
    // eslint-disable-next-line error-handling/no-silent-catch -- parse failure is the return value
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  if (!record) return null;
  const type = record['type'];
  if (type === 'hello') {
    const deviceId = record['deviceId'];
    const deviceToken = record['deviceToken'];
    if (typeof deviceId !== 'string' || typeof deviceToken !== 'string') {
      return null;
    }
    const protocolVersion =
      typeof record['protocolVersion'] === 'number'
        ? record['protocolVersion']
        : RUNNER_PROTOCOL_VERSION;
    const hello: InboundHello = {
      type: 'hello',
      protocolVersion,
      deviceId,
      deviceToken,
      capabilities: asStringArray(record['capabilities']),
    };
    if (typeof record['memoryMode'] === 'string') {
      hello.memoryMode = record['memoryMode'];
    }
    return hello;
  }
  if (type === 'ping' || type === 'pong') {
    const ts = typeof record['ts'] === 'number' ? record['ts'] : Date.now();
    return { type, ts };
  }
  if (type === 'invoke.result') {
    const id = record['id'];
    if (typeof id !== 'string') return null;
    const frame: InboundInvokeResult = {
      type: 'invoke.result',
      id,
      ok: record['ok'] === true,
    };
    if ('result' in record) frame.result = record['result'];
    const err = asRecord(record['error']);
    if (
      err &&
      typeof err['code'] === 'string' &&
      typeof err['message'] === 'string'
    ) {
      frame.error = { code: err['code'], message: err['message'] };
    }
    return frame;
  }
  return null;
}

export function helloOkFrame(input: {
  approvedCapabilities: string[];
  permissionTier: RunnerPermissionTier;
  memoryMode: string;
  workspacePack: string;
}): { type: 'hello.ok' } & typeof input {
  return { type: 'hello.ok', ...input };
}
