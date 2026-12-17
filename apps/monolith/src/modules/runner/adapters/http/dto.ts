import { z } from 'zod';

export const pairingCodeResponseSchema = z.object({
  code: z.string(),
  expiresAt: z.string(),
});

export const pairRunnerSchema = z.object({
  code: z.string().min(4).max(64),
  displayName: z.string().min(1).max(120),
  platform: z.string().min(1).max(64),
  capabilities: z.array(z.string().min(1).max(128)).max(64).optional(),
  protocolVersion: z.number().int().positive().optional(),
});
export type PairRunnerDto = z.infer<typeof pairRunnerSchema>;

export const pairRunnerResponseSchema = z.object({
  deviceId: z.string(),
  deviceToken: z.string(),
  protocolVersion: z.number().int(),
  approvedCapabilities: z.array(z.string()),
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

export const deletedSchema = z.object({ deleted: z.literal(true) });

export const invokeRunnerSchema = z.object({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()).optional(),
  timeoutMs: z.number().int().positive().max(600_000).optional(),
});
export type InvokeRunnerDto = z.infer<typeof invokeRunnerSchema>;

export const invokeRunnerResponseSchema = z.object({
  id: z.string(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
    })
    .optional(),
});
