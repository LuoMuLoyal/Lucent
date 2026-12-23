import {
  CAPABILITY_CATALOG,
  collectActiveComposeProfiles,
  resolveCapabilityDeclarations,
  type CapabilitySlot,
} from './catalog.js';

export const CAPABILITY_PRESET_IDS = ['lite', 'standard', 'full'] as const;

export type CapabilityPresetId = (typeof CAPABILITY_PRESET_IDS)[number];

/** Slot id → declared value for a self-host preset. */
export type CapabilityPresetValues = Readonly<Record<string, string | boolean>>;

export type CapabilityPreset = {
  id: CapabilityPresetId;
  label: string;
  description: string;
  values: CapabilityPresetValues;
};

/**
 * Self-host installer presets (slot values only). Compose profiles are derived
 * via {@link resolvePresetComposeProfiles} when exporting capabilities.json.
 *
 * Catalog `defaultDeclared` stays unchanged: lite’s `storage=local` is preset-
 * only (see self-hosting plan).
 */
export const CAPABILITY_PRESETS: readonly CapabilityPreset[] = [
  {
    id: 'lite',
    label: 'Lite',
    description:
      'Core only: Postgres + Redis + single-process app. Local storage, log mail, AI and sidecars off. Admin API/console on.',
    values: {
      storage: 'local',
      mail: 'log',
      ai: '',
      lightrag: false,
      semantica: false,
      hypergraph: false,
      mem0: false,
      rnacos: false,
      mcp: false,
      graphql: true,
      admin_api: true,
      admin_console: true,
      reverse_proxy: 'none',
      vector: 'pgvector',
      push: 'none',
      otel: true,
      // Avoid bundled collector profile on the smallest SKU.
      otel_exporter: 'external',
      observability_sink: 'openobserve',
      langfuse: false,
      metrics: true,
      worker_mode: 'full',
    },
  },
  {
    id: 'standard',
    label: 'Standard',
    description:
      'Lite plus S3/rustfs, openai-compatible operator AI, and LightRAG (sidecar env required).',
    values: {
      storage: 's3',
      mail: 'log',
      ai: 'openai-compatible',
      lightrag: true,
      semantica: false,
      hypergraph: false,
      mem0: false,
      rnacos: false,
      mcp: false,
      graphql: true,
      admin_api: true,
      admin_console: true,
      reverse_proxy: 'none',
      vector: 'pgvector',
      push: 'none',
      otel: true,
      otel_exporter: 'bundled',
      observability_sink: 'openobserve',
      langfuse: false,
      metrics: true,
      worker_mode: 'full',
    },
  },
  {
    id: 'full',
    label: 'Full',
    description:
      'Standard plus Mem0. Graph sidecars and reverse_proxy (caddy|traefik|nginx) stay off until the installer selects them.',
    values: {
      storage: 's3',
      mail: 'log',
      ai: 'openai-compatible',
      lightrag: true,
      semantica: false,
      hypergraph: false,
      mem0: true,
      rnacos: false,
      mcp: false,
      graphql: true,
      admin_api: true,
      admin_console: true,
      reverse_proxy: 'none',
      vector: 'pgvector',
      push: 'none',
      otel: true,
      otel_exporter: 'bundled',
      observability_sink: 'openobserve',
      langfuse: false,
      metrics: true,
      worker_mode: 'full',
    },
  },
] as const;

export type CapabilityPresetJson = {
  id: CapabilityPresetId;
  label: string;
  description: string;
  values: Record<string, string | boolean>;
  composeProfiles: string[];
};

/** Map preset slot values onto env keys for declaration resolution. */
export function presetValuesToEnvOverlay(
  values: CapabilityPresetValues,
  catalog: readonly CapabilitySlot[] = CAPABILITY_CATALOG,
): Partial<Record<string, string | boolean>> {
  const byId = new Map(catalog.map((slot) => [slot.id, slot]));
  const overlay: Partial<Record<string, string | boolean>> = {};
  for (const [slotId, declared] of Object.entries(values)) {
    const slot = byId.get(slotId);
    if (slot === undefined) {
      continue;
    }
    overlay[slot.envKey] = declared;
  }
  return overlay;
}

export function resolvePresetComposeProfiles(
  values: CapabilityPresetValues,
  catalog: readonly CapabilitySlot[] = CAPABILITY_CATALOG,
): string[] {
  const declarations = resolveCapabilityDeclarations(
    presetValuesToEnvOverlay(values, catalog),
  );
  return collectActiveComposeProfiles(declarations);
}

export function buildCapabilityPresetsDocument(
  presets: readonly CapabilityPreset[] = CAPABILITY_PRESETS,
  catalog: readonly CapabilitySlot[] = CAPABILITY_CATALOG,
): CapabilityPresetJson[] {
  return presets.map((preset) => ({
    id: preset.id,
    label: preset.label,
    description: preset.description,
    values: { ...preset.values },
    composeProfiles: resolvePresetComposeProfiles(preset.values, catalog),
  }));
}
