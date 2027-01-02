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

export interface PluginComponentContribution {
  readonly id: string;
  readonly surfaces?: readonly string[];
  readonly sizes?: readonly string[];
  readonly render?: Readonly<Record<string, unknown>>;
  readonly configSchema?: string;
  readonly data?: readonly Readonly<Record<string, unknown>>[];
}

export interface PluginLayoutTemplateContribution {
  readonly id: string;
  readonly surface: string;
  readonly path: string;
  readonly isDefault?: boolean;
}

export interface PluginSkillContribution {
  readonly path: string;
}

export interface PluginConnectorContribution {
  readonly slug: string;
  readonly displayName: string;
  readonly url: string;
  readonly authMode: string;
  readonly transport?: string;
}

export interface PluginToolManifestContribution {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export interface PluginRuleManifestContribution {
  readonly id?: string;
  readonly path?: string;
  readonly ruleIds?: readonly string[];
}

export type PluginSettingType = 'boolean' | 'string' | 'number' | 'select';

export interface PluginSettingOption {
  readonly value: string;
  readonly label: LocalizedString;
}

export interface PluginSettingContribution {
  readonly key: string;
  readonly type: PluginSettingType;
  readonly title: LocalizedString;
  readonly description?: LocalizedString;
  readonly defaultValue?: string | number | boolean;
  readonly options?: readonly PluginSettingOption[];
}

export interface PluginAssetContribution {
  readonly id: string;
  readonly path: string;
  readonly kind?: string;
  readonly sha256?: string;
}

export interface PluginTabContribution {
  readonly id: string;
  readonly path: string;
  readonly title: LocalizedString;
  readonly group?: LocalizedString;
  readonly icon?: string;
  readonly order?: number;
  readonly defaultVisible?: boolean;
  readonly special?: boolean;
  readonly public?: boolean;
}

export interface PluginServiceContribution {
  readonly id: string;
  readonly title: LocalizedString;
  readonly description?: LocalizedString;
}

export interface PluginRouteContribution {
  readonly id: string;
  readonly path: string;
  readonly title: LocalizedString;
  readonly description?: LocalizedString;
  readonly component: string;
  readonly public?: boolean;
}

export interface PluginActionContribution {
  readonly id: string;
  readonly title: LocalizedString;
  readonly description?: LocalizedString;
}

export interface PluginDependencyDeclaration {
  readonly plugins: readonly string[];
}

export const emptyPluginDependencies: PluginDependencyDeclaration = {
  plugins: [],
};

export interface PluginManifestContributions {
  readonly components: readonly PluginComponentContribution[];
  readonly layoutTemplates: readonly PluginLayoutTemplateContribution[];
  readonly skills: readonly PluginSkillContribution[];
  readonly connectors: readonly PluginConnectorContribution[];
  readonly tools: readonly PluginToolManifestContribution[];
  readonly rules: readonly PluginRuleManifestContribution[];
  readonly settings: readonly PluginSettingContribution[];
  readonly models: readonly Readonly<Record<string, unknown>>[];
  readonly assets: readonly PluginAssetContribution[];
  readonly tabs: readonly PluginTabContribution[];
  readonly services: readonly PluginServiceContribution[];
  readonly routes: readonly PluginRouteContribution[];
  readonly actions: readonly PluginActionContribution[];
}

export interface PluginNetworkDeclaration {
  readonly allowedDomains: readonly string[];
}

export const emptyPluginContributions: PluginManifestContributions = {
  components: [],
  layoutTemplates: [],
  skills: [],
  connectors: [],
  tools: [],
  rules: [],
  settings: [],
  models: [],
  assets: [],
  tabs: [],
  services: [],
  routes: [],
  actions: [],
};

export const emptyPluginNetwork: PluginNetworkDeclaration = {
  allowedDomains: [],
};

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
  readonly network: PluginNetworkDeclaration;
  readonly contributions: PluginManifestContributions;
  readonly dependencies: PluginDependencyDeclaration;
}
