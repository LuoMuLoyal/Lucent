import { EnvKey } from '../env/env-keys.enum.js';

/**
 * Self-host capability slots. Each slot is either:
 * - `toggle` — `*_ENABLED=true|false` (explicit on/off)
 * - `choice` — `*_PROVIDER` / `*_DRIVER` enum (pick one implementation)
 *
 * Compose profile names must stay in sync with `compose/main/*.yaml`.
 * Nest module names are documentation for operators; conditional import
 * lives in `app.module.ts`.
 */
export type CapabilityKind = 'toggle' | 'choice';

export type CapabilitySlot = {
  id: string;
  kind: CapabilityKind;
  /** Primary env key that declares enablement or selection. */
  envKey: EnvKey;
  /** Human-readable label for admin / doctor surfaces. */
  label: string;
  /** Docker Compose profile that starts the matching process, if any. */
  composeProfile?: string;
  /** Nest module (or surface) gated by this slot, if any. */
  nestModule?: string;
  /** Allowed values for `choice` slots. */
  choices?: readonly string[];
  /** Default when env is unset (after zod defaults). */
  defaultDeclared: string | boolean;
};

export const CAPABILITY_CATALOG: readonly CapabilitySlot[] = [
  {
    id: 'storage',
    kind: 'choice',
    envKey: EnvKey.STORAGE_PROVIDER,
    label: 'Object storage',
    composeProfile: 'rustfs',
    nestModule: 'StorageModule',
    choices: ['s3', 'tencent-cos', 'ali-oss', 'local'] as const,
    defaultDeclared: 's3',
  },
  {
    id: 'mail',
    kind: 'choice',
    envKey: EnvKey.MAIL_DRIVER,
    label: 'Mail driver',
    nestModule: 'MailModule',
    choices: ['log', 'smtp'] as const,
    defaultDeclared: 'log',
  },
  {
    id: 'ai',
    kind: 'choice',
    envKey: EnvKey.AI_PROVIDER,
    label: 'AI provider',
    nestModule: 'LlmRuntimeModule',
    choices: ['openai-compatible', ''] as const,
    defaultDeclared: '',
  },
  {
    id: 'lightrag',
    kind: 'toggle',
    envKey: EnvKey.LIGHTRAG_ENABLED,
    label: 'LightRAG retrieval',
    composeProfile: 'lightrag',
    nestModule: 'AssistantModule (LightragClient)',
    defaultDeclared: false,
  },
  {
    id: 'semantica',
    kind: 'toggle',
    envKey: EnvKey.SEMANTICA_ENABLED,
    label: 'Semantica ontology',
    // Graph host compose; not a main-host profile.
    nestModule: 'AssistantModule (SemanticaClient)',
    defaultDeclared: false,
  },
  {
    id: 'hypergraph',
    kind: 'toggle',
    envKey: EnvKey.HYPERGRAPH_ENABLED,
    label: 'Hypergraph Bolt',
    nestModule: 'AssistantModule (HypergraphClient)',
    defaultDeclared: false,
  },
  {
    id: 'mem0',
    kind: 'toggle',
    envKey: EnvKey.MEM0_ENABLED,
    label: 'Mem0 memory',
    composeProfile: 'mem0',
    nestModule: 'AssistantModule (Mem0Client)',
    defaultDeclared: false,
  },
  {
    id: 'rnacos',
    kind: 'toggle',
    envKey: EnvKey.RNACOS_ENABLED,
    label: 'rnacos runtime config',
    composeProfile: 'rnacos',
    nestModule: 'RuntimeConfigModule',
    defaultDeclared: false,
  },
  {
    id: 'mcp',
    kind: 'toggle',
    envKey: EnvKey.MCP_ENABLED,
    label: 'MCP endpoint',
    nestModule: 'McpModule',
    defaultDeclared: false,
  },
  {
    id: 'admin_api',
    kind: 'toggle',
    envKey: EnvKey.ADMIN_API_ENABLED,
    label: 'Admin HTTP API',
    nestModule: 'AdminModule',
    defaultDeclared: true,
  },
  {
    id: 'admin_console',
    kind: 'toggle',
    envKey: EnvKey.ADMIN_CONSOLE_ENABLED,
    label: 'Admin SPA (/admin)',
    nestModule: 'admin-console setup',
    defaultDeclared: true,
  },
  {
    id: 'jpush',
    kind: 'toggle',
    envKey: EnvKey.JPUSH_ENABLED,
    label: 'JPush remote notifications',
    nestModule: 'NotificationsModule (JpushPushProvider)',
    defaultDeclared: false,
  },
  {
    id: 'otel',
    kind: 'toggle',
    envKey: EnvKey.OTEL_ENABLED,
    label: 'OpenTelemetry SDK',
    composeProfile: 'observability',
    defaultDeclared: true,
  },
  {
    id: 'langfuse',
    kind: 'toggle',
    envKey: EnvKey.LANGFUSE_ENABLED,
    label: 'Langfuse tracing',
    defaultDeclared: false,
  },
  {
    id: 'metrics',
    kind: 'toggle',
    envKey: EnvKey.METRICS_ENABLED,
    label: 'Prometheus /metrics',
    defaultDeclared: true,
  },
] as const;

export type CapabilityDeclaration = {
  id: string;
  kind: CapabilityKind;
  label: string;
  envKey: string;
  /** Toggle: boolean. Choice: selected value (may be empty string). */
  declared: boolean | string;
  composeProfile?: string;
  nestModule?: string;
};

/**
 * Resolve the catalog against a flat env/runtime value map.
 * Toggle slots treat only the string `'true'` as on (Nest/zod convention).
 */
export function resolveCapabilityDeclarations(
  values: Partial<Record<string, string | boolean | undefined>>,
): CapabilityDeclaration[] {
  return CAPABILITY_CATALOG.map((slot) => {
    const raw = values[slot.envKey];
    let declared: boolean | string;
    if (slot.kind === 'toggle') {
      if (raw === undefined || raw === '') {
        declared = slot.defaultDeclared;
      } else if (typeof raw === 'boolean') {
        declared = raw;
      } else {
        declared = raw === 'true';
      }
    } else if (raw === undefined) {
      declared = slot.defaultDeclared;
    } else {
      declared = typeof raw === 'boolean' ? String(raw) : raw;
    }
    return {
      id: slot.id,
      kind: slot.kind,
      label: slot.label,
      envKey: slot.envKey,
      declared,
      ...(slot.composeProfile === undefined
        ? {}
        : { composeProfile: slot.composeProfile }),
      ...(slot.nestModule === undefined ? {} : { nestModule: slot.nestModule }),
    };
  });
}
