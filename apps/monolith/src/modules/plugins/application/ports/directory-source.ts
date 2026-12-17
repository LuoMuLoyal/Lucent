import type { ManifestExtras } from '../../domain/directory/compatibility.js';
import type {
  PluginRulePackContribution,
  PluginToolContribution,
} from '../../domain/directory/contributions.js';
import type { PluginIndex } from '../../domain/directory/entry.js';

/**
 * Outbound port: load the official plugin index + per-plugin manifest extras.
 * Production implementation validates JSON with Ajv against the shared schemas.
 */
export abstract class DirectorySource {
  abstract loadIndex(): PluginIndex;

  abstract loadManifestExtras(): ReadonlyMap<string, ManifestExtras>;

  /** Whether `pluginId` appears in the bundled index at all. */
  abstract isKnownPlugin(pluginId: string): boolean;

  /** `contributes.tools` from kind=server (and any) manifests. */
  abstract loadToolContributions(): readonly PluginToolContribution[];

  /** Inline `contributes.rules` packs (id + ruleIds) from bundled manifests. */
  abstract loadRulePackContributions(): readonly PluginRulePackContribution[];
}

/** Host plugin API version implemented by this Lucent + Luminous pair. */
export const HOST_PLUGIN_API = '1.0.0';
