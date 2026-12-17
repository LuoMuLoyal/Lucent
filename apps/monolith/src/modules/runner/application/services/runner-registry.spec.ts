import { describe, expect, it } from 'vitest';
import { MemoryRunnerStore } from '../testing/memory-runner-store.js';
import { RunnerRegistry } from './runner-registry.js';

describe('RunnerRegistry', () => {
  it('pairs a device with a one-time code and lists it', async () => {
    const store = new MemoryRunnerStore();
    const registry = new RunnerRegistry(store);

    const issued = await registry.createPairingCode('user-1');
    expect(issued.isOk()).toBe(true);
    if (issued.isErr()) return;
    const { code } = issued.value;

    const paired = await registry.pair({
      code,
      displayName: 'desk',
      platform: 'windows',
      capabilities: ['system.run', 'file.fetch'],
    });
    expect(paired.isOk()).toBe(true);
    if (paired.isErr()) return;
    expect(paired.value.deviceToken.length).toBeGreaterThan(20);
    expect(paired.value.approvedCapabilities).toEqual([
      'system.run',
      'file.fetch',
    ]);

    const reuse = await registry.pair({
      code,
      displayName: 'other',
      platform: 'linux',
    });
    expect(reuse.isErr()).toBe(true);

    const listed = await registry.listDevices('user-1');
    expect(listed.isOk()).toBe(true);
    if (listed.isErr()) return;
    expect(listed.value).toHaveLength(1);
    expect(listed.value[0]?.displayName).toBe('desk');
  });

  it('authenticates a device token and rejects reuse after revoke', async () => {
    const store = new MemoryRunnerStore();
    const registry = new RunnerRegistry(store);
    const issued = await registry.createPairingCode('user-1');
    expect(issued.isOk()).toBe(true);
    if (issued.isErr()) return;

    const paired = await registry.pair({
      code: issued.value.code,
      displayName: 'desk',
      platform: 'linux',
      capabilities: ['dir.list'],
    });
    expect(paired.isOk()).toBe(true);
    if (paired.isErr()) return;

    const auth = await registry.authenticateDevice(paired.value.deviceToken);
    expect(auth.isOk()).toBe(true);
    if (auth.isErr()) return;
    expect(auth.value.id).toBe(paired.value.deviceId);

    await registry.revokeDevice('user-1', paired.value.deviceId);
    const after = await registry.authenticateDevice(paired.value.deviceToken);
    expect(after.isErr()).toBe(true);
  });

  it('revokes and patches permission tier', async () => {
    const store = new MemoryRunnerStore();
    const registry = new RunnerRegistry(store);
    const issued = await registry.createPairingCode('user-1');
    expect(issued.isOk()).toBe(true);
    if (issued.isErr()) return;

    const paired = await registry.pair({
      code: issued.value.code,
      displayName: 'desk',
      platform: 'darwin',
      capabilities: ['dir.list'],
    });
    expect(paired.isOk()).toBe(true);
    if (paired.isErr()) return;

    const patched = await registry.patchDevice(
      'user-1',
      paired.value.deviceId,
      {
        permissionTier: 'full',
        approvedCapabilities: ['dir.list', 'file.write'],
      },
    );
    expect(patched.isOk()).toBe(true);
    if (patched.isErr()) return;
    expect(patched.value.permissionTier).toBe('full');
    expect(patched.value.approvedCapabilities).toEqual([
      'dir.list',
      'file.write',
    ]);

    const revoked = await registry.revokeDevice(
      'user-1',
      paired.value.deviceId,
    );
    expect(revoked.isOk()).toBe(true);

    const listed = await registry.listDevices('user-1');
    expect(listed.isOk()).toBe(true);
    if (listed.isErr()) return;
    expect(listed.value).toHaveLength(0);
  });
});
