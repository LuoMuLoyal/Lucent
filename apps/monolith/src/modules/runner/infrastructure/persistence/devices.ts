import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  RunnerMemoryMode,
  RunnerPermissionTier,
  RunnerWorkspacePack,
} from '../../domain/device.js';
import {
  RunnerStore,
  type StoredPairingCode,
  type StoredRunnerDevice,
} from '../../application/ports/device-store.js';

function asStringArray(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function toTier(value: string): RunnerPermissionTier {
  if (value === 'full' || value === 'ask' || value === 'restricted')
    return value;
  return 'ask';
}

function toMemoryMode(value: string): RunnerMemoryMode {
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

function toWorkspacePack(value: string): RunnerWorkspacePack {
  if (value === 'openclaw' || value === 'minimal' || value === 'none') {
    return value;
  }
  return 'openclaw';
}

function mapDevice(row: {
  id: string;
  userId: string;
  displayName: string;
  platform: string;
  protocolVersion: number;
  capabilities: Prisma.JsonValue;
  approvedCapabilities: Prisma.JsonValue;
  permissionTier: string;
  memoryMode: string;
  workspacePack: string;
  tokenHash: string;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): StoredRunnerDevice {
  return {
    id: row.id,
    userId: row.userId,
    displayName: row.displayName,
    platform: row.platform,
    protocolVersion: row.protocolVersion,
    capabilities: asStringArray(row.capabilities),
    approvedCapabilities: asStringArray(row.approvedCapabilities),
    permissionTier: toTier(row.permissionTier),
    memoryMode: toMemoryMode(row.memoryMode),
    workspacePack: toWorkspacePack(row.workspacePack),
    tokenHash: row.tokenHash,
    lastSeenAt: row.lastSeenAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapPairing(row: {
  id: string;
  userId: string;
  code: string;
  approvedCapabilities: Prisma.JsonValue | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}): StoredPairingCode {
  return {
    id: row.id,
    userId: row.userId,
    code: row.code,
    approvedCapabilities:
      row.approvedCapabilities == null
        ? null
        : asStringArray(row.approvedCapabilities),
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
    createdAt: row.createdAt,
  };
}

@Injectable()
export class PrismaRunners extends RunnerStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async createPairingCode(input: {
    userId: string;
    code: string;
    expiresAt: Date;
    approvedCapabilities?: string[];
  }): Promise<StoredPairingCode> {
    const row = await this.prisma.runnerPairingCode.create({
      data: {
        userId: input.userId,
        code: input.code,
        expiresAt: input.expiresAt,
        ...(input.approvedCapabilities !== undefined
          ? { approvedCapabilities: input.approvedCapabilities }
          : {}),
      },
    });
    return mapPairing(row);
  }

  async findUsablePairingCode(code: string): Promise<StoredPairingCode | null> {
    const row = await this.prisma.runnerPairingCode.findFirst({
      where: {
        code,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    return row ? mapPairing(row) : null;
  }

  async markPairingCodeUsed(id: string, usedAt: Date): Promise<void> {
    await this.prisma.runnerPairingCode.update({
      where: { id },
      data: { usedAt },
    });
  }

  async createDevice(input: {
    userId: string;
    displayName: string;
    platform: string;
    protocolVersion: number;
    capabilities: string[];
    approvedCapabilities: string[];
    permissionTier: RunnerPermissionTier;
    tokenHash: string;
  }): Promise<StoredRunnerDevice> {
    const row = await this.prisma.runnerDevice.create({
      data: {
        userId: input.userId,
        displayName: input.displayName,
        platform: input.platform,
        protocolVersion: input.protocolVersion,
        capabilities: input.capabilities,
        approvedCapabilities: input.approvedCapabilities,
        permissionTier: input.permissionTier,
        tokenHash: input.tokenHash,
      },
    });
    return mapDevice(row);
  }

  async listDevicesForUser(userId: string): Promise<StoredRunnerDevice[]> {
    const rows = await this.prisma.runnerDevice.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapDevice);
  }

  async findDeviceForUser(
    userId: string,
    deviceId: string,
  ): Promise<StoredRunnerDevice | null> {
    const row = await this.prisma.runnerDevice.findFirst({
      where: { id: deviceId, userId, revokedAt: null },
    });
    return row ? mapDevice(row) : null;
  }

  async revokeDevice(
    userId: string,
    deviceId: string,
    at: Date,
  ): Promise<boolean> {
    const result = await this.prisma.runnerDevice.updateMany({
      where: { id: deviceId, userId, revokedAt: null },
      data: { revokedAt: at },
    });
    return result.count > 0;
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
    const existing = await this.findDeviceForUser(userId, deviceId);
    if (!existing) return null;
    const row = await this.prisma.runnerDevice.update({
      where: { id: deviceId },
      data: {
        ...(patch.displayName !== undefined
          ? { displayName: patch.displayName }
          : {}),
        ...(patch.permissionTier !== undefined
          ? { permissionTier: patch.permissionTier }
          : {}),
        ...(patch.approvedCapabilities !== undefined
          ? { approvedCapabilities: patch.approvedCapabilities }
          : {}),
        ...(patch.memoryMode !== undefined
          ? { memoryMode: patch.memoryMode }
          : {}),
        ...(patch.workspacePack !== undefined
          ? { workspacePack: patch.workspacePack }
          : {}),
      },
    });
    return mapDevice(row);
  }

  async findDeviceByTokenHash(
    tokenHash: string,
  ): Promise<StoredRunnerDevice | null> {
    const row = await this.prisma.runnerDevice.findFirst({
      where: { tokenHash, revokedAt: null },
    });
    return row ? mapDevice(row) : null;
  }

  async touchLastSeen(deviceId: string, at: Date): Promise<void> {
    await this.prisma.runnerDevice.updateMany({
      where: { id: deviceId, revokedAt: null },
      data: { lastSeenAt: at },
    });
  }
}
