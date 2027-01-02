/**
 * Pure directory filtering: minAppVersion + pluginApi + blocked (Obsidian
 * versions.json / VS Code engines style). Uses the `semver` package — do not
 * reimplement range checks.
 */

import semver from 'semver';

import {
  emptyPluginContributions,
  emptyPluginDependencies,
  emptyPluginNetwork,
  type LocalizedString,
  type PluginBlockedRule,
  type PluginDependencyDeclaration,
  type PluginDirectoryItem,
  type PluginIndex,
  type PluginIndexEntry,
  type PluginIndexVersion,
  type PluginManifestContributions,
  type PluginManifestPermission,
  type PluginNetworkDeclaration,
} from './entry.js';

export interface ManifestExtras {
  readonly description?: LocalizedString;
  readonly permissions: readonly PluginManifestPermission[];
  readonly removable: boolean;
  readonly safetyCritical: boolean;
  readonly defaultEnabled: boolean;
  readonly network?: PluginNetworkDeclaration;
  readonly contributions?: PluginManifestContributions;
  readonly dependencies?: PluginDependencyDeclaration;
}

/**
 * Picks the newest version whose `minAppVersion` is satisfied by `appVersion`,
 * drops blocked versions, and requires `pluginApi` to satisfy the host API
 * (host implements `hostPluginApi`, package asks for a range).
 */
export function selectCompatibleVersion(
  entry: PluginIndexEntry,
  appVersion: string,
  hostPluginApi: string,
  blocked: readonly PluginBlockedRule[],
): PluginIndexVersion | null {
  const coercedApp = semver.coerce(appVersion);
  if (coercedApp == null) return null;

  const blockedForId = blocked.filter((rule) => rule.id === entry.id);

  const candidates = [...entry.versions]
    .filter((version) => {
      if (isBlocked(version.version, blockedForId)) return false;
      const min = semver.coerce(version.minAppVersion);
      if (min == null) return false;
      if (semver.lt(coercedApp, min)) return false;
      // Package declares the API range it needs; host version must satisfy it.
      return semver.satisfies(hostPluginApi, version.pluginApi, {
        includePrerelease: true,
      });
    })
    .sort((left, right) => semver.rcompare(left.version, right.version));

  return candidates[0] ?? null;
}

export function filterDirectory(
  index: PluginIndex,
  appVersion: string,
  hostPluginApi: string,
  extrasById: ReadonlyMap<string, ManifestExtras>,
): PluginDirectoryItem[] {
  const blocked = index.blocked ?? [];
  const items: PluginDirectoryItem[] = [];

  for (const entry of index.plugins) {
    const chosen = selectCompatibleVersion(
      entry,
      appVersion,
      hostPluginApi,
      blocked,
    );
    if (chosen == null) continue;

    const extras = extrasById.get(entry.id);
    items.push({
      id: entry.id,
      name: entry.name,
      publisher: entry.publisher,
      tier: entry.tier,
      kind: entry.kind,
      version: chosen.version,
      minAppVersion: chosen.minAppVersion,
      pluginApi: chosen.pluginApi,
      path: chosen.path,
      permissions: extras?.permissions ?? [],
      removable: extras?.removable ?? true,
      safetyCritical: extras?.safetyCritical ?? false,
      defaultEnabled: extras?.defaultEnabled ?? false,
      network: extras?.network ?? emptyPluginNetwork,
      contributions: extras?.contributions ?? emptyPluginContributions,
      dependencies: extras?.dependencies ?? emptyPluginDependencies,
      ...(chosen.sha256 !== undefined ? { sha256: chosen.sha256 } : {}),
      ...(chosen.signature !== undefined
        ? { signature: chosen.signature }
        : {}),
      ...(extras?.description !== undefined
        ? { description: extras.description }
        : {}),
    });
  }

  return items;
}

function isBlocked(
  version: string,
  rules: readonly PluginBlockedRule[],
): boolean {
  return rules.some((rule) =>
    semver.satisfies(version, rule.versions, { includePrerelease: true }),
  );
}
