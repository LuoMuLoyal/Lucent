import { z } from 'zod';

export const pairingCodeResponseSchema = z.object({
  code: z.string().meta({ example: 'a1b2c3d4' }),
  expiresAt: z.string().meta({ example: '2026-12-18T12:00:00.000Z' }),
});

/** Optional prefs from Luminous; applied on pair as a subset of declared caps. */
export const createRunnerPairingCodeSchema = z.object({
  approvedCapabilities: z.array(z.string().min(1).max(128)).max(64).optional(),
});
export type CreateRunnerPairingCodeDto = z.infer<
  typeof createRunnerPairingCodeSchema
>;

export const pairRunnerSchema = z.object({
  code: z.string().min(4).max(64),
  displayName: z.string().min(1).max(120),
  platform: z.string().min(1).max(64),
  capabilities: z.array(z.string().min(1).max(128)).max(64).optional(),
  /** Explicit approve set (subset of capabilities). Omits → safer defaults. */
  approvedCapabilities: z.array(z.string().min(1).max(128)).max(64).optional(),
  protocolVersion: z.number().int().positive().optional(),
});
export type PairRunnerDto = z.infer<typeof pairRunnerSchema>;

export const pairRunnerResponseSchema = z.object({
  deviceId: z
    .string()
    .meta({ example: '0f4d3c1a-8b7e-4a2f-9c6d-5e3b1a2c4d6e' }),
  deviceToken: z.string().meta({ example: 'devtok_9f2c1e4a7b8d4c6e' }),
  protocolVersion: z.number().int().meta({ example: 1 }),
  approvedCapabilities: z
    .array(z.string())
    .meta({ example: ['dir.list', 'file.fetch'] }),
});

export const runnerDeviceSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  platform: z.string(),
  protocolVersion: z.number().int(),
  capabilities: z.array(z.string()),
  approvedCapabilities: z.array(z.string()),
  permissionTier: z.enum(['full', 'ask', 'restricted']),
  memoryMode: z.enum(['none', 'local', 'mem0', 'both']),
  workspacePack: z.enum(['openclaw', 'minimal', 'none']),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
  online: z.boolean(),
});

export const runnerDeviceListSchema = z.object({
  items: z.array(runnerDeviceSchema),
});

export const patchRunnerSchema = z.object({
  displayName: z.string().min(1).max(120).optional(),
  permissionTier: z.enum(['full', 'ask', 'restricted']).optional(),
  approvedCapabilities: z.array(z.string().min(1).max(128)).max(64).optional(),
  memoryMode: z.enum(['none', 'local', 'mem0', 'both']).optional(),
  workspacePack: z.enum(['openclaw', 'minimal', 'none']).optional(),
});
export type PatchRunnerDto = z.infer<typeof patchRunnerSchema>;

export const deletedSchema = z.object({
  deleted: z.literal(true).meta({ example: true }),
});

export const invokeRunnerSchema = z.object({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()).optional(),
  timeoutMs: z.number().int().positive().max(600_000).optional(),
});
export type InvokeRunnerDto = z.infer<typeof invokeRunnerSchema>;

export const invokeRunnerResponseSchema = z.object({
  id: z.string().meta({ example: 'inv_9f2c1e4a7b8d4c6e' }),
  ok: z.boolean().meta({ example: true }),
  result: z
    .unknown()
    .optional()
    .meta({ example: { entries: [] } }),
  error: z
    .object({
      code: z.string().meta({ example: 'OFFLINE' }),
      message: z.string().meta({ example: 'runner offline' }),
    })
    .optional(),
});

export const decideRunnerApprovalSchema = z.object({
  decision: z
    .enum(['allow-once', 'allow-always', 'deny'])
    .meta({ example: 'allow-once' }),
});
export type DecideRunnerApprovalDto = z.infer<
  typeof decideRunnerApprovalSchema
>;

export const decideRunnerApprovalResponseSchema = z.object({
  id: z.string().meta({ example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890' }),
  decision: z
    .enum(['allow-once', 'allow-always', 'deny'])
    .meta({ example: 'allow-once' }),
  kind: z.enum(['runner', 'connector']).meta({ example: 'runner' }),
  toolName: z.string().meta({ example: 'system_run' }),
  summary: z.string().meta({ example: 'ls -la' }),
  fingerprint: z.string().meta({ example: 'sha256hex…' }),
});
