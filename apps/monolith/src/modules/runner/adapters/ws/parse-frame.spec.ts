import { describe, expect, it } from 'vitest';
import { helloOkFrame, parseInboundFrame } from './parse-frame.js';

describe('parseInboundFrame', () => {
  it('parses hello', () => {
    const frame = parseInboundFrame(
      JSON.stringify({
        type: 'hello',
        protocolVersion: 1,
        deviceId: 'd1',
        deviceToken: 'tok',
        capabilities: ['dir.list'],
      }),
    );
    expect(frame).toEqual({
      type: 'hello',
      protocolVersion: 1,
      deviceId: 'd1',
      deviceToken: 'tok',
      capabilities: ['dir.list'],
    });
  });

  it('rejects garbage', () => {
    expect(parseInboundFrame('not-json')).toBeNull();
    expect(parseInboundFrame(JSON.stringify({ type: 'nope' }))).toBeNull();
  });

  it('builds hello.ok', () => {
    expect(
      helloOkFrame({
        approvedCapabilities: ['dir.list'],
        permissionTier: 'ask',
        memoryMode: 'both',
        workspacePack: 'openclaw',
      }),
    ).toEqual({
      type: 'hello.ok',
      approvedCapabilities: ['dir.list'],
      permissionTier: 'ask',
      memoryMode: 'both',
      workspacePack: 'openclaw',
    });
  });
});
