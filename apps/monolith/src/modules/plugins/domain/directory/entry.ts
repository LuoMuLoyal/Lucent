/**
 * Directory entry types (shared shape with Luminous `plugins/index.json`).
 *
 * The server does not invent a second catalog model — it loads the bundled
 * index and filters it. Field names match the JSON Schema under
 * `infrastructure/directory/schemas/`.
 */

export type PluginTier = 'official' | 'community' | 'private';
export type PluginKind = 'builtin' | 'declarative' | 'server';

export interface LocalizedString {
  readonly [locale: string]: string;
}

export interface PluginIndexVersion {
  readonly version: string;
  readonly minAppVersion: string;
  readonly pluginApi: string;
  readonly path: string;
  readonly sha256?: string;
  readonly signature?: string;
}

export interface PluginIndexEntry {
  readonly id: string;
  readonly name: LocalizedString;
  readonly publisher: string;
  readonly tier: PluginTier;
  readonly kind: PluginKind;
  readonly latest: string;
  readonly versions: readonly PluginIndexVersion[];
}

export interface PluginBlockedRule {
  readonly id: string;
  readonly versions: string;
  readonly reason: string;
}

export interface PluginIndex {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly plugins: readonly PluginIndexEntry[];
  readonly blocked?: readonly PluginBlockedRule[];
}

export interface PluginManifestPermission {
  readonly scope: string;
  readonly resources?: readonly string[];
  readonly reason: string;
}

export interface PluginManifestDistribution {
  readonly removable: boolean;
  readonly safetyCritical: boolean;
  readonly defaultEnabled: boolean;
}

/** Slimmed directory item returned on the wire (chosen compatible version). */
export interface PluginDirectoryItem {
  readonly id: string;
  readonly name: LocalizedString;
  readonly description?: LocalizedString;
  readonly publisher: string;
  readonly tier: PluginTier;
  readonly kind: PluginKind;
  readonly version: string;
  readonly minAppVersion: string;
  readonly pluginApi: string;
  readonly path: string;
  readonly sha256?: string;
  readonly signature?: string;
  readonly permissions: readonly PluginManifestPermission[];
  readonly removable: boolean;
  readonly safetyCritical: boolean;
  readonly defaultEnabled: boolean;
}
