import { randomUUID } from 'node:crypto';
import type {
  RunnerMemoryMode,
  RunnerPermissionTier,
  RunnerWorkspacePack,
} from '../../domain/device.js';
import {
  RunnerStore,
  type StoredPairingCode,
  type StoredRunnerDevice,
} from '../ports/device-store.js';

export class MemoryRunnerStore extends RunnerStore {
  readonly devices = new Map<string, StoredRunnerDevice>();
  readonly pairings = new Map<string, StoredPairingCode>();

  createPairingCode(input: {
    userId: string;
    code: string;
    expiresAt: Date;
    approvedCapabilities?: string[];
  }): Promise<StoredPairingCode> {
    const row: StoredPairingCode = {
      id: randomUUID(),
      userId: input.userId,
      code: input.code,
      approvedCapabilities:
        input.approvedCapabilities === undefined
          ? null
          : [...input.approvedCapabilities],
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: new Date(),
    };
    this.pairings.set(row.id, row);
    return Promise.resolve(row);
  }

  findUsablePairingCode(code: string): Promise<StoredPairingCode | null> {
    for (const row of this.pairings.values()) {
      if (
        row.code === code &&
        row.usedAt == null &&
        row.expiresAt.getTime() > Date.now()
      ) {
        return Promise.resolve(row);
      }
    }
    return Promise.resolve(null);
  }

  markPairingCodeUsed(id: string, usedAt: Date): Promise<void> {
    const row = this.pairings.get(id);
    if (row) {
      this.pairings.set(id, { ...row, usedAt });
    }
    return Promise.resolve();
  }

  createDevice(input: {
    userId: string;
    displayName: string;
    platform: string;
    protocolVersion: number;
    capabilities: string[];
    approvedCapabilities: string[];
    permissionTier: RunnerPermissionTier;
    tokenHash: string;
  }): Promise<StoredRunnerDevice> {
    const now = new Date();
    const row: StoredRunnerDevice = {
      id: randomUUID(),
      userId: input.userId,
      displayName: input.displayName,
      platform: input.platform,
      protocolVersion: input.protocolVersion,
      capabilities: [...input.capabilities],
      approvedCapabilities: [...input.approvedCapabilities],
      permissionTier: input.permissionTier,
      memoryMode: 'both',
      workspacePack: 'openclaw',
      tokenHash: input.tokenHash,
      lastSeenAt: null,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.devices.set(row.id, row);
    return Promise.resolve(row);
  }

  listDevicesForUser(userId: string): Promise<StoredRunnerDevice[]> {
    return Promise.resolve(
      [...this.devices.values()]
        .filter((row) => row.userId === userId && row.revokedAt == null)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    );
  }

  findDeviceForUser(
    userId: string,
    deviceId: string,
  ): Promise<StoredRunnerDevice | null> {
    const row = this.devices.get(deviceId);
    if (!row || row.userId !== userId || row.revokedAt != null) {
      return Promise.resolve(null);
    }
    return Promise.resolve(row);
  }

  async revokeDevice(
    userId: string,
    deviceId: string,
    at: Date,
  ): Promise<boolean> {
    const row = await this.findDeviceForUser(userId, deviceId);
    if (!row) return false;
    this.devices.set(deviceId, { ...row, revokedAt: at, updatedAt: at });
    return true;
  }

  async updateDevice(
    userId: string,
    deviceId: string,
    patch: {
      displayName?: string;
      permissionTier?: RunnerPermissionTier;
      approvedCapabilities?: string[];
      memoryMode?: RunnerMemoryMode;
      workspacePack?: RunnerWorkspacePack;
    },
  ): Promise<StoredRunnerDevice | null> {
    const row = await this.findDeviceForUser(userId, deviceId);
    if (!row) return null;
    const next: StoredRunnerDevice = {
      ...row,
      displayName: patch.displayName ?? row.displayName,
      permissionTier: patch.permissionTier ?? row.permissionTier,
      approvedCapabilities:
        patch.approvedCapabilities ?? row.approvedCapabilities,
      memoryMode: patch.memoryMode ?? row.memoryMode,
      workspacePack: patch.workspacePack ?? row.workspacePack,
      updatedAt: new Date(),
    };
    this.devices.set(deviceId, next);
    return next;
  }

  findDeviceByTokenHash(tokenHash: string): Promise<StoredRunnerDevice | null> {
    for (const row of this.devices.values()) {
      if (row.tokenHash === tokenHash && row.revokedAt == null) {
        return Promise.resolve(row);
      }
    }
    return Promise.resolve(null);
  }

  touchLastSeen(deviceId: string, at: Date): Promise<void> {
    const row = this.devices.get(deviceId);
    if (row && row.revokedAt == null) {
      this.devices.set(deviceId, { ...row, lastSeenAt: at, updatedAt: at });
    }
    return Promise.resolve();
  }
}
