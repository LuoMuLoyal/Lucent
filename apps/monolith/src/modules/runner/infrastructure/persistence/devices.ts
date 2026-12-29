import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  RunnerDevice,
  RunnerPairingCode,
} from '../../../../common/contracts/prisma.js';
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

function asStringArray(value: RunnerDevice['capabilities']): string[] {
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

function mapDevice(row: RunnerDevice): StoredRunnerDevice {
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

function mapPairing(row: RunnerPairingCode): StoredPairingCode {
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
    const row = await this.prisma.orm.RunnerPairingCode.create({
      userId: input.userId,
      code: input.code,
      expiresAt: input.expiresAt,
      ...(input.approvedCapabilities !== undefined
        ? { approvedCapabilities: input.approvedCapabilities }
        : {}),
    });
    return mapPairing(row);
  }

  async findUsablePairingCode(code: string): Promise<StoredPairingCode | null> {
    const now = new Date();
    const row = await this.prisma.orm.RunnerPairingCode.where({
      code,
      usedAt: null,
    })
      .where((pairing) => pairing.expiresAt.gt(now))
      .first();
    return row ? mapPairing(row) : null;
  }

  async markPairingCodeUsed(id: string, usedAt: Date): Promise<void> {
    await this.prisma.orm.RunnerPairingCode.where({ id }).updateFirst({
      usedAt,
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
    const row = await this.prisma.orm.RunnerDevice.create({
      userId: input.userId,
      displayName: input.displayName,
      platform: input.platform,
      protocolVersion: input.protocolVersion,
      capabilities: input.capabilities,
      approvedCapabilities: input.approvedCapabilities,
      permissionTier: input.permissionTier,
      tokenHash: input.tokenHash,
    });
    return mapDevice(row);
  }

  async listDevicesForUser(userId: string): Promise<StoredRunnerDevice[]> {
    const rows = await this.prisma.orm.RunnerDevice.where({
      userId,
      revokedAt: null,
    })
      .orderBy((device) => device.createdAt.desc())
      .all();
    return rows.map(mapDevice);
  }

  async findDeviceForUser(
    userId: string,
    deviceId: string,
  ): Promise<StoredRunnerDevice | null> {
    const row = await this.prisma.orm.RunnerDevice.where({
      id: deviceId,
      userId,
      revokedAt: null,
    }).first();
    return row ? mapDevice(row) : null;
  }

  async revokeDevice(
    userId: string,
    deviceId: string,
    at: Date,
  ): Promise<boolean> {
    const count = await this.prisma.orm.RunnerDevice.where({
      id: deviceId,
      userId,
      revokedAt: null,
    }).updateAndCount({ revokedAt: at });
    return count > 0;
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
    const row = await this.prisma.orm.RunnerDevice.where({
      id: deviceId,
    }).updateFirst({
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
    });
    return row ? mapDevice(row) : null;
  }

  async findDeviceByTokenHash(
    tokenHash: string,
  ): Promise<StoredRunnerDevice | null> {
    const row = await this.prisma.orm.RunnerDevice.where({
      tokenHash,
      revokedAt: null,
    }).first();
    return row ? mapDevice(row) : null;
  }

  async touchLastSeen(deviceId: string, at: Date): Promise<void> {
    await this.prisma.orm.RunnerDevice.where({
      id: deviceId,
      revokedAt: null,
    }).updateAndCount({ lastSeenAt: at });
  }
}
