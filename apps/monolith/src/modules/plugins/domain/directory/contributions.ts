/**
 * Declarative / server contribution slices loaded from bundled manifests.
 * Client packages may keep rule packs on disk; Lucent inlines ruleIds.
 */

export interface PluginToolContribution {
  readonly pluginId: string;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface PluginRulePackContribution {
  readonly pluginId: string;
  readonly packId: string;
  readonly ruleIds: readonly string[];
  readonly defaultEnabled: boolean;
}
