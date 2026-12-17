export type RunnerPermissionTier = 'full' | 'ask' | 'restricted';

export const RUNNER_PROTOCOL_VERSION = 1;

/** Capability ids aligned with OpenClaw node command surface (subset). */
export const RUNNER_CAPABILITY_IDS = [
  'system.run',
  'system.which',
  'file.fetch',
  'file.write',
  'dir.list',
  'file.stat',
  'mcp.tools.call',
] as const;

export type RunnerCapabilityId = (typeof RUNNER_CAPABILITY_IDS)[number];

export type RunnerDeviceView = {
  id: string;
  displayName: string;
  platform: string;
  protocolVersion: number;
  capabilities: string[];
  approvedCapabilities: string[];
  permissionTier: RunnerPermissionTier;
  lastSeenAt: string | null;
  createdAt: string;
  /** True when this process currently holds an authed WSS session for the device. */
  online?: boolean;
};

export function isPermissionTier(value: string): value is RunnerPermissionTier {
  return value === 'full' || value === 'ask' || value === 'restricted';
}
