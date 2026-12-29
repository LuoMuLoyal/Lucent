import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  RUNNER_PROTOCOL_VERSION,
  type RunnerDeviceView,
  type RunnerMemoryMode,
  type RunnerPermissionTier,
  type RunnerWorkspacePack,
  isMemoryMode,
  isPermissionTier,
  isWorkspacePack,
} from '../../domain/device.js';
import { RunnerStore, type StoredRunnerDevice } from '../ports/device-store.js';

const PAIRING_TTL_MS = 600_000;
const PAIRING_CODE_BYTES = 4;
const DEVICE_TOKEN_BYTES = 32;

/** File and directory caps approved on first pair. Shell and MCP stay off. */
const PAIRING_DEFAULT_APPROVED = new Set([
  'dir.list',
  'file.fetch',
  'file.stat',
  'file.write',
]);

/**
 * Intersect an explicit approve list with declared caps. When the client omits
 * a list, fall back to the safer recommended defaults.
 */
function resolveApprovedCapabilities(
  declared: string[],
  requested: string[] | undefined,
): string[] {
  const declaredSet = new Set(declared);
  if (requested !== undefined) {
    return requested.filter((id) => declaredSet.has(id));
  }
  return declared.filter((id) => PAIRING_DEFAULT_APPROVED.has(id));
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toView(row: {
  id: string;
  displayName: string;
  platform: string;
  protocolVersion: number;
  capabilities: string[];
  approvedCapabilities: string[];
  permissionTier: RunnerPermissionTier;
  memoryMode: RunnerMemoryMode;
  workspacePack: RunnerWorkspacePack;
  lastSeenAt: Date | null;
  createdAt: Date;
}): RunnerDeviceView {
  return {
    id: row.id,
    displayName: row.displayName,
    platform: row.platform,
    protocolVersion: row.protocolVersion,
    capabilities: row.capabilities,
    approvedCapabilities: row.approvedCapabilities,
    permissionTier: row.permissionTier,
    memoryMode: row.memoryMode,
    workspacePack: row.workspacePack,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function settled<T>(promise: Promise<T>): ResultAsync<T, DomainFailure> {
  return fromPromise(promise, (error: unknown): never => {
    throw error;
  });
}

function missing(): DomainFailure {
  return createDomainFailure({ kind: 'not_found', code: 'RESOURCE_NOT_FOUND' });
}

function validation(detail: string): DomainFailure {
  return createDomainFailure({
    kind: 'validation',
    code: 'VALIDATION_FAILED',
    detail,
  });
}

@Injectable()
export class RunnerRegistry {
  constructor(private readonly store: RunnerStore) {}

  createPairingCode(
    userId: string,
    prefs?: { approvedCapabilities?: string[] },
  ): ResultAsync<{ code: string; expiresAt: string }, DomainFailure> {
    const code = randomBytes(PAIRING_CODE_BYTES).toString('hex');
    const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
    const approvedCapabilities =
      prefs?.approvedCapabilities === undefined
        ? undefined
        : asStringArray(prefs.approvedCapabilities);
    return settled(
      this.store.createPairingCode({
        userId,
        code,
        expiresAt,
        ...(approvedCapabilities !== undefined ? { approvedCapabilities } : {}),
      }),
    ).map(() => ({ code, expiresAt: expiresAt.toISOString() }));
  }

  pair(input: {
    code: string;
    displayName: string;
    platform: string;
    capabilities?: string[];
    approvedCapabilities?: string[];
    protocolVersion?: number;
  }): ResultAsync<
    {
      deviceId: string;
      deviceToken: string;
      protocolVersion: number;
      approvedCapabilities: string[];
    },
    DomainFailure
  > {
    return settled(this.store.findUsablePairingCode(input.code.trim())).andThen(
      (pairing) => {
        if (!pairing) {
          return errAsync(validation('Pairing code is invalid or expired'));
        }

        const capabilities = asStringArray(input.capabilities);
        // Keep the runner's full declared surface. Approve only a subset:
        // pair body wins, else pairing-code prefs from Luminous, else the
        // safer file/dir defaults (not system.run / mcp.tools.call).
        const approvedCapabilities = resolveApprovedCapabilities(
          capabilities,
          input.approvedCapabilities !== undefined
            ? asStringArray(input.approvedCapabilities)
            : (pairing.approvedCapabilities ?? undefined),
        );
        const protocolVersion =
          input.protocolVersion ?? RUNNER_PROTOCOL_VERSION;
        const deviceToken =
          randomBytes(DEVICE_TOKEN_BYTES).toString('base64url');

        return settled(
          this.store.createDevice({
            userId: pairing.userId,
            displayName: input.displayName.trim() || 'lucent-runner',
            platform: input.platform.trim() || 'unknown',
            protocolVersion,
            capabilities,
            approvedCapabilities,
            permissionTier: 'ask',
            tokenHash: hashToken(deviceToken),
          }),
        ).andThen((device) =>
          settled(this.store.markPairingCodeUsed(pairing.id, new Date())).map(
            () => ({
              deviceId: device.id,
              deviceToken,
              protocolVersion: device.protocolVersion,
              approvedCapabilities: device.approvedCapabilities,
            }),
          ),
        );
      },
    );
  }

  listDevices(userId: string): ResultAsync<RunnerDeviceView[], DomainFailure> {
    return settled(this.store.listDevicesForUser(userId)).map((rows) =>
      rows.map(toView),
    );
  }

  revokeDevice(
    userId: string,
    deviceId: string,
  ): ResultAsync<{ deleted: true }, DomainFailure> {
    return settled(
      this.store.revokeDevice(userId, deviceId, new Date()),
    ).andThen((revoked) =>
      revoked ? okAsync({ deleted: true as const }) : errAsync(missing()),
    );
  }

  patchDevice(
    userId: string,
    deviceId: string,
    patch: {
      displayName?: string;
      permissionTier?: string;
      approvedCapabilities?: string[];
      memoryMode?: string;
      workspacePack?: string;
    },
  ): ResultAsync<RunnerDeviceView, DomainFailure> {
    const next: {
      displayName?: string;
      permissionTier?: RunnerPermissionTier;
      approvedCapabilities?: string[];
      memoryMode?: RunnerMemoryMode;
      workspacePack?: RunnerWorkspacePack;
    } = {};
    if (patch.displayName !== undefined) {
      next.displayName = patch.displayName.trim();
    }
    if (patch.permissionTier !== undefined) {
      if (!isPermissionTier(patch.permissionTier)) {
        return errAsync(
          validation('permissionTier must be full | ask | restricted'),
        );
      }
      next.permissionTier = patch.permissionTier;
    }
    if (patch.approvedCapabilities !== undefined) {
      next.approvedCapabilities = asStringArray(patch.approvedCapabilities);
    }
    if (patch.memoryMode !== undefined) {
      if (!isMemoryMode(patch.memoryMode)) {
        return errAsync(
          validation('memoryMode must be none | local | mem0 | both'),
        );
      }
      next.memoryMode = patch.memoryMode;
    }
    if (patch.workspacePack !== undefined) {
      if (!isWorkspacePack(patch.workspacePack)) {
        return errAsync(
          validation('workspacePack must be openclaw | minimal | none'),
        );
      }
      next.workspacePack = patch.workspacePack;
    }
    return settled(this.store.updateDevice(userId, deviceId, next)).andThen(
      (updated) =>
        updated == null ? errAsync(missing()) : okAsync(toView(updated)),
    );
  }

  /**
   * Resolve a device from the raw device token (WS / invoke auth).
   * Device tokens never authorize user API routes.
   */
  authenticateDevice(
    deviceToken: string,
  ): ResultAsync<StoredRunnerDevice, DomainFailure> {
    const tokenHash = hashToken(deviceToken);
    return settled(this.store.findDeviceByTokenHash(tokenHash)).andThen(
      (device) => {
        if (!device) {
          return errAsync(
            createDomainFailure({
              kind: 'authentication',
              code: 'AUTH_REQUIRED',
              detail: 'Invalid or revoked runner device token',
            }),
          );
        }
        return settled(this.store.touchLastSeen(device.id, new Date())).map(
          () => device,
        );
      },
    );
  }
}
