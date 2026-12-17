/**
 * PluginInstall aggregate rules: known-plugin check + revision precondition.
 * Enable/disable is always the user's choice — no forced-on / cannot-disable gate.
 */

import type { DomainFailure } from '../../../../common/result/index.js';

export interface PluginInstallState {
  readonly pluginId: string;
  readonly version: string;
  readonly enabled: boolean;
  readonly revision: number;
  readonly updatedAt: Date;
}

export interface PluginInstallSaveRequest {
  readonly pluginId: string;
  readonly version: string;
  readonly enabled: boolean;
  /** Revision the client last read, or null for blind overwrite. */
  readonly ifVersion: number | null;
}

export interface InstallPolicyHints {
  readonly knownPlugin: boolean;
}

export function validateSaveRequest(
  request: PluginInstallSaveRequest,
  policy: InstallPolicyHints,
): DomainFailure | null {
  if (!policy.knownPlugin) {
    return {
      _tag: 'DomainFailure',
      kind: 'validation',
      code: 'PLUGIN_UNKNOWN',
      args: { pluginId: request.pluginId },
    };
  }

  return null;
}

export function validateRevisionPrecondition(
  stored: PluginInstallState | null,
  ifVersion: number | null,
): DomainFailure | null {
  if (ifVersion == null) return null;

  if (stored == null) {
    return {
      _tag: 'DomainFailure',
      kind: 'conflict',
      code: 'PLUGIN_REVISION_CONFLICT',
      args: { currentRevision: 0 },
    };
  }

  if (stored.revision !== ifVersion) {
    return {
      _tag: 'DomainFailure',
      kind: 'conflict',
      code: 'PLUGIN_REVISION_CONFLICT',
      args: { currentRevision: stored.revision },
    };
  }

  return null;
}

export function nextRevision(stored: PluginInstallState | null): number {
  return (stored?.revision ?? 0) + 1;
}
