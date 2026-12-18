import type {
  RunnerMemoryMode,
  RunnerPermissionTier,
  RunnerWorkspacePack,
} from '../../domain/device.js';

export type StoredRunnerDevice = {
  id: string;
  userId: string;
  displayName: string;
  platform: string;
  protocolVersion: number;
  capabilities: string[];
  approvedCapabilities: string[];
  permissionTier: RunnerPermissionTier;
  memoryMode: RunnerMemoryMode;
  workspacePack: RunnerWorkspacePack;
  tokenHash: string;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type StoredPairingCode = {
  id: string;
  userId: string;
  code: string;
  /** Prefs from createPairingCode; applied on pair as ∩ declared. */
  approvedCapabilities: string[] | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};

export abstract class RunnerStore {
  abstract createPairingCode(input: {
    userId: string;
    code: string;
    expiresAt: Date;
    approvedCapabilities?: string[];
  }): Promise<StoredPairingCode>;

  abstract findUsablePairingCode(
    code: string,
  ): Promise<StoredPairingCode | null>;

  abstract markPairingCodeUsed(id: string, usedAt: Date): Promise<void>;

  abstract createDevice(input: {
    userId: string;
    displayName: string;
    platform: string;
    protocolVersion: number;
    capabilities: string[];
    approvedCapabilities: string[];
    permissionTier: RunnerPermissionTier;
    tokenHash: string;
  }): Promise<StoredRunnerDevice>;

  abstract listDevicesForUser(userId: string): Promise<StoredRunnerDevice[]>;

  abstract findDeviceForUser(
    userId: string,
    deviceId: string,
  ): Promise<StoredRunnerDevice | null>;

  abstract revokeDevice(
    userId: string,
    deviceId: string,
    at: Date,
  ): Promise<boolean>;

  abstract updateDevice(
    userId: string,
    deviceId: string,
    patch: {
      displayName?: string;
      permissionTier?: RunnerPermissionTier;
      approvedCapabilities?: string[];
      memoryMode?: RunnerMemoryMode;
      workspacePack?: RunnerWorkspacePack;
    },
  ): Promise<StoredRunnerDevice | null>;

  abstract findDeviceByTokenHash(
    tokenHash: string,
  ): Promise<StoredRunnerDevice | null>;

  abstract touchLastSeen(deviceId: string, at: Date): Promise<void>;
}
