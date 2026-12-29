import { EnvKey } from '../env/env-keys.enum.js';
import { OPERATOR_AI_PROVIDER_CHOICES } from '../services/operator-ai-protocol.js';
import {
  buildCapabilityStatusMessages,
  type CapabilityRuntimeStatus,
} from './status-messages.js';

export type { CapabilityRuntimeStatus } from './status-messages.js';
export {
  CAPABILITY_RUNTIME_STATUSES,
  buildCapabilityStatusMessages,
  toolDisabledMessage,
} from './status-messages.js';

/**
 * Self-host capability slots. Each slot is either:
 * - `toggle` — `*_ENABLED=true|false` (explicit on/off)
 * - `choice` — `*_PROVIDER` / `*_DRIVER` / mode enum (pick one implementation)
 *
 * Two ownership models:
 * - `lucent` — Nest binds a runtime; zod gates secrets; compose profiles follow
 *   `profilesByChoice` (or a single `composeProfile` for toggles).
 * - `sidecar` — Lucent only toggles / talks HTTP; backend selection lives in
 *   `infra/<sidecar>/.env` (see `sidecarBackends`).
 *
 * Compose profile names must stay in sync with `compose/main/*.yaml`.
 * Nest module names are documentation for operators; conditional import
 * lives in `app.module.ts`.
 */
export type CapabilityKind = 'toggle' | 'choice';

export type CapabilityBackendOwnership = 'lucent' | 'sidecar';

/** Compose profile name, or `null` when this choice starts no profile. */
export type ComposeProfileMapping = string | readonly string[] | null;

export type SidecarBackendOption = {
  id: string;
  label: string;
  /** Env keys the operator sets inside the sidecar env file. */
  envKeys: readonly string[];
  /** Human note (e.g. ingest lock). */
  note?: string;
};

export type CapabilitySlot = {
  id: string;
  kind: CapabilityKind;
  /** Primary env key that declares enablement or selection. */
  envKey: EnvKey;
  /** Human-readable label for admin / doctor surfaces. */
  label: string;
  /**
   * Fixed compose profile for toggles (or choices without per-value map).
   * Prefer `profilesByChoice` for Lucent-owned choices.
   */
  composeProfile?: string;
  /**
   * Choice → compose profile(s). `null` means no profile for that value.
   * When present, resolved `composeProfile` on declarations comes from here.
   */
  profilesByChoice?: Readonly<Record<string, ComposeProfileMapping>>;
  /** Nest module (or surface) gated by this slot, if any. */
  nestModule?: string;
  /** Allowed values for `choice` slots. */
  choices?: readonly string[];
  /** Default when env is unset (after zod defaults). */
  defaultDeclared: string | boolean;
  /** Who owns the concrete backend implementation. */
  backendOwnership?: CapabilityBackendOwnership;
  /** Other catalog slot ids (or `id=value`) that must be on / selected. */
  requires?: readonly string[];
  /** Other catalog slot ids (or `id=value`) that conflict. */
  conflicts?: readonly string[];
  /** Sidecar-owned backend menu (not read by Nest). */
  sidecarBackends?: readonly SidecarBackendOption[];
  /** Operator-facing note (installers / capabilities.json). */
  note?: string;
};

/**
 * Main-compose profiles that are intentionally not catalog slots
 * (ops / retained stacks). Installer CI should treat these as exempt.
 */
export const CAPABILITY_EXEMPT_COMPOSE_PROFILES = [
  'mq',
  'orchestrator',
  'sentinel',
  /** IM channel sidecar (apps/channel); enabled explicitly via compose profile. */
  'channels',
  /** Self-hosted OIDC auth sidecars (Logto / Pocket ID); enabled via credentials. */
  'logto',
  'pocket-id',
  /** Graph host / Semantica dependency; not a Lucent capability slot. */
  'neo4j',
  /** LightRAG optional graph engine; selected via sidecarBackends, not a slot. */
  'memgraph',
  /** Semantica optional FalkorDB engine; selected via sidecarBackends, not a slot. */
  'falkordb',
] as const;

export const CAPABILITY_CATALOG: readonly CapabilitySlot[] = [
  {
    id: 'storage',
    kind: 'choice',
    envKey: EnvKey.STORAGE_PROVIDER,
    label: 'Object storage',
    nestModule: 'StorageModule',
    choices: ['s3', 'tencent-cos', 'ali-oss', 'local'] as const,
    defaultDeclared: 's3',
    backendOwnership: 'lucent',
    profilesByChoice: {
      s3: 'rustfs',
      'tencent-cos': null,
      'ali-oss': null,
      local: null,
    },
  },
  {
    id: 'mail',
    kind: 'choice',
    envKey: EnvKey.MAIL_DRIVER,
    label: 'Mail driver',
    nestModule: 'MailModule',
    choices: ['log', 'smtp'] as const,
    defaultDeclared: 'log',
    backendOwnership: 'lucent',
  },
  {
    id: 'ai',
    kind: 'choice',
    envKey: EnvKey.AI_PROVIDER,
    label: 'AI provider (operator roles)',
    nestModule: 'LlmRuntimeModule',
    choices: OPERATOR_AI_PROVIDER_CHOICES,
    defaultDeclared: '',
    backendOwnership: 'lucent',
    note: 'Operator roles share modelProtocols via AI_PROVIDER (openai-compatible aliases openai-completions). Per-role AI_*_BASE_URL / API_KEY / MODEL. User-configured models still pick protocol per provider in the models module; both paths execute through pi-ai.',
  },
  {
    id: 'lightrag',
    kind: 'toggle',
    envKey: EnvKey.LIGHTRAG_ENABLED,
    label: 'LightRAG retrieval',
    composeProfile: 'lightrag',
    nestModule: 'CorpusModule (LightragClient)',
    defaultDeclared: false,
    backendOwnership: 'sidecar',
    // Any non-empty AI_PROVIDER; LightRAG's own LLM lives in infra/lightrag/.env.
    requires: ['ai'],
    // LightRAG LLM keys live in infra/lightrag/.env — not Lucent AI_PROVIDER.
    sidecarBackends: [
      {
        id: 'pg-table',
        label: 'PostgreSQL four-pack (default)',
        envKeys: [
          'LIGHTRAG_KV_STORAGE',
          'LIGHTRAG_VECTOR_STORAGE',
          'LIGHTRAG_GRAPH_STORAGE',
          'LIGHTRAG_DOC_STATUS_STORAGE',
          'POSTGRES_HOST',
          'POSTGRES_DATABASE',
        ],
        note: 'PGKVStorage + PGVectorStorage + PGTableGraphStorage + PGDocStatusStorage. Do not change after ingest. Independent of Lucent VECTOR_PROVIDER.',
      },
      {
        id: 'neo4j-graph',
        label: 'Neo4j graph + PostgreSQL KV/vector',
        envKeys: [
          'LIGHTRAG_GRAPH_STORAGE',
          'NEO4J_URI',
          'NEO4J_USERNAME',
          'NEO4J_PASSWORD',
          'LIGHTRAG_KV_STORAGE',
          'LIGHTRAG_VECTOR_STORAGE',
          'LIGHTRAG_DOC_STATUS_STORAGE',
        ],
        note: 'LIGHTRAG_GRAPH_STORAGE=Neo4JStorage. Needs Neo4j (graph host or BYO). Empty store only — not a hot swap.',
      },
      {
        id: 'memgraph-graph',
        label: 'Memgraph graph + PostgreSQL KV/vector (lightweight)',
        envKeys: [
          'LIGHTRAG_GRAPH_STORAGE',
          'MEMGRAPH_URI',
          'MEMGRAPH_USERNAME',
          'MEMGRAPH_PASSWORD',
          'MEMGRAPH_DATABASE',
          'LIGHTRAG_KV_STORAGE',
          'LIGHTRAG_VECTOR_STORAGE',
          'LIGHTRAG_DOC_STATUS_STORAGE',
        ],
        note: 'LIGHTRAG_GRAPH_STORAGE=MemgraphStorage (upstream official). Compose profile memgraph or BYO bolt URI. Do not co-start with neo4j (same default Bolt port). Empty store only.',
      },
      {
        id: 'milvus-vector',
        label: 'Milvus vector + keep KV/graph as configured',
        envKeys: [
          'LIGHTRAG_VECTOR_STORAGE',
          'MILVUS_URI',
          'MILVUS_USER',
          'MILVUS_PASSWORD',
          'MILVUS_DB_NAME',
        ],
        note: 'Set LIGHTRAG_VECTOR_STORAGE=MilvusVectorDBStorage in infra/lightrag/.env (sidecar keys, not Lucent VECTOR_PROVIDER / MILVUS_URL). Empty store only.',
      },
      {
        id: 'qdrant-vector',
        label: 'Qdrant vector + keep KV/graph as configured',
        envKeys: [
          'LIGHTRAG_VECTOR_STORAGE',
          'QDRANT_URL',
          'QDRANT_API_KEY',
          'QDRANT_COLLECTION_NAME',
        ],
        note: 'Set LIGHTRAG_VECTOR_STORAGE=QdrantVectorDBStorage in infra/lightrag/.env. Empty store only; not Lucent VECTOR_PROVIDER.',
      },
      {
        id: 'chroma-vector',
        label: 'Chroma vector + keep KV/graph as configured',
        envKeys: [
          'LIGHTRAG_VECTOR_STORAGE',
          'CHROMA_URL',
          'CHROMA_COLLECTION_NAME',
        ],
        note: 'Set LIGHTRAG_VECTOR_STORAGE=ChromaVectorDBStorage in infra/lightrag/.env when the sidecar image supports it. Empty store only.',
      },
    ],
  },

  {
    id: 'semantica',
    kind: 'toggle',
    envKey: EnvKey.SEMANTICA_ENABLED,
    label: 'Semantica ontology',
    composeProfile: 'semantica',
    nestModule: 'CorpusModule (SemanticaClient)',
    defaultDeclared: false,
    backendOwnership: 'sidecar',
    sidecarBackends: [
      {
        id: 'neo4j-graph',
        label: 'Neo4j (default)',
        envKeys: [
          'SEMANTICA_BASE_URL',
          'SEMANTICA_API_KEY',
          'NEO4J_URI',
          'NEO4J_PASSWORD',
        ],
        note: 'Sidecar GRAPH_BACKEND=neo4j. Compose: --profile neo4j --profile semantica. Empty store only — not a hot swap.',
      },
      {
        id: 'falkordb-graph',
        label: 'FalkorDB (lightweight, Semantica official)',
        envKeys: [
          'SEMANTICA_BASE_URL',
          'SEMANTICA_API_KEY',
          'FALKORDB_HOST',
          'FALKORDB_PORT',
          'FALKORDB_PASSWORD',
          'FALKORDB_GRAPH_NAME',
        ],
        note: 'Sidecar GRAPH_BACKEND=falkordb. Compose profile falkordb + semantica (port 6379; can coexist with neo4j). Empty store only.',
      },
      {
        id: 'apache-age',
        label: 'Apache AGE (BYO PostgreSQL, Semantica official)',
        envKeys: [
          'SEMANTICA_BASE_URL',
          'SEMANTICA_API_KEY',
          'AGE_CONNECTION_STRING',
          'AGE_GRAPH_NAME',
        ],
        note: 'Sidecar GRAPH_BACKEND=apache-age. BYO Postgres+AGE; Lucent does not ship AGE compose (ADR-0022 left AGE as default).',
      },
      {
        id: 'amazon-neptune',
        label: 'Amazon Neptune (BYO AWS, Semantica official)',
        envKeys: [
          'SEMANTICA_BASE_URL',
          'SEMANTICA_API_KEY',
          'NEPTUNE_ENDPOINT',
          'NEPTUNE_PORT',
          'NEPTUNE_REGION',
        ],
        note: 'Sidecar GRAPH_BACKEND=amazon-neptune. BYO cluster; IAM/bolt via sidecar env.',
      },
      {
        id: 'byo-url',
        label: 'Bring-your-own Semantica URL',
        envKeys: ['SEMANTICA_BASE_URL', 'SEMANTICA_API_KEY'],
        note: 'Do not start compose profiles; point SEMANTICA_BASE_URL at a reachable sidecar (any of its graph backends).',
      },
    ],
  },
  {
    id: 'hypergraph',
    kind: 'toggle',
    envKey: EnvKey.HYPERGRAPH_ENABLED,
    label: 'Hypergraph Bolt',
    composeProfile: 'hypergraph',
    nestModule: 'CorpusModule (HypergraphClient)',
    defaultDeclared: false,
    backendOwnership: 'sidecar',
    sidecarBackends: [
      {
        id: 'compose-local',
        label: 'Compose profile hypergraph (TypeDB + service)',
        envKeys: ['HYPERGRAPH_GRPC_TARGET', 'HYPERGRAPH_API_TOKEN'],
        note: 'Self-host: --profile hypergraph. Graph host: include hypergraph in COMPOSE_PROFILES.',
      },
      {
        id: 'byo-grpc',
        label: 'Bring-your-own Hypergraph gRPC',
        envKeys: ['HYPERGRAPH_GRPC_TARGET', 'HYPERGRAPH_API_TOKEN'],
        note: 'Do not start the profile; point HYPERGRAPH_GRPC_TARGET at host:port.',
      },
    ],
  },
  {
    id: 'mem0',
    kind: 'toggle',
    envKey: EnvKey.MEM0_ENABLED,
    label: 'Mem0 memory',
    composeProfile: 'mem0',
    nestModule: 'AssistantModule (Mem0Client)',
    defaultDeclared: false,
    backendOwnership: 'sidecar',
  },
  {
    id: 'rnacos',
    kind: 'toggle',
    envKey: EnvKey.RNACOS_ENABLED,
    label: 'rnacos runtime config',
    composeProfile: 'rnacos',
    nestModule: 'RuntimeConfigModule',
    defaultDeclared: false,
    backendOwnership: 'sidecar',
  },
  {
    id: 'mcp',
    kind: 'toggle',
    envKey: EnvKey.MCP_ENABLED,
    label: 'MCP endpoint',
    nestModule: 'McpModule',
    defaultDeclared: false,
    backendOwnership: 'lucent',
  },
  {
    id: 'graphql',
    kind: 'toggle',
    envKey: EnvKey.GRAPHQL_ENABLED,
    label: 'GraphQL API',
    nestModule: 'GraphqlModule',
    defaultDeclared: true,
    backendOwnership: 'lucent',
  },
  {
    id: 'admin_api',
    kind: 'toggle',
    envKey: EnvKey.ADMIN_API_ENABLED,
    label: 'Admin HTTP API',
    nestModule: 'AdminModule',
    defaultDeclared: true,
    backendOwnership: 'lucent',
  },
  {
    id: 'admin_console',
    kind: 'toggle',
    envKey: EnvKey.ADMIN_CONSOLE_ENABLED,
    label: 'Admin SPA (/admin)',
    nestModule: 'admin-console setup',
    defaultDeclared: true,
    backendOwnership: 'lucent',
  },
  {
    id: 'reverse_proxy',
    kind: 'choice',
    envKey: EnvKey.REVERSE_PROXY,
    label: 'Reverse proxy / TLS',
    choices: ['none', 'caddy', 'traefik', 'nginx'] as const,
    defaultDeclared: 'none',
    backendOwnership: 'lucent',
    profilesByChoice: {
      none: null,
      caddy: 'caddy',
      traefik: 'traefik',
      nginx: 'nginx',
    },
    note: 'Edge only — no docker.sock. Set PROXY_DOMAIN + TRUST_PROXY=true. Caddy/Traefik: ACME (optional PROXY_ACME_EMAIL). Nginx: mount certs under infra/proxy/certs. Do not enable more than one proxy profile.',
  },
  {
    id: 'vector',
    kind: 'choice',
    envKey: EnvKey.VECTOR_PROVIDER,
    label: 'Vector store (assistant passages)',
    nestModule: 'AssistantModule (VectorStoreFactory)',
    choices: ['pgvector', 'milvus', 'qdrant', 'chroma', 'none'] as const,
    defaultDeclared: 'pgvector',
    backendOwnership: 'lucent',
    profilesByChoice: {
      pgvector: null,
      milvus: null,
      qdrant: null,
      chroma: null,
      none: null,
    },
    note: 'Lucent-owned passage embeddings (DrugBank etc.). Default pgvector needs CREATE EXTENSION vector. External: MILVUS_URL / QDRANT_URL / CHROMA_URL. LightRAG keeps its own store in sidecar env.',
  },
  {
    id: 'push',
    kind: 'choice',
    envKey: EnvKey.PUSH_PROVIDER,
    label: 'Push provider',
    nestModule: 'NotificationsModule (PushProvider)',
    choices: ['none', 'log', 'jpush'] as const,
    defaultDeclared: 'none',
    backendOwnership: 'lucent',
  },

  {
    id: 'otel',
    kind: 'toggle',
    envKey: EnvKey.OTEL_ENABLED,
    label: 'OpenTelemetry SDK',
    defaultDeclared: true,
    backendOwnership: 'lucent',
  },
  {
    id: 'otel_exporter',
    kind: 'choice',
    envKey: EnvKey.OTEL_EXPORTER_MODE,
    label: 'OpenTelemetry exporter',
    choices: ['bundled', 'external'] as const,
    defaultDeclared: 'bundled',
    backendOwnership: 'sidecar',
    requires: ['otel'],
    profilesByChoice: {
      bundled: 'observability',
      external: null,
    },
  },
  {
    id: 'observability_sink',
    kind: 'choice',
    envKey: EnvKey.OBSERVABILITY_SINK,
    label: 'Observability collector sink',
    choices: ['openobserve', 'signoz', 'grafana'] as const,
    defaultDeclared: 'openobserve',
    backendOwnership: 'sidecar',
    requires: ['otel', 'otel_exporter=bundled'],
    sidecarBackends: [
      {
        id: 'openobserve',
        label: 'OpenObserve (default)',
        envKeys: [
          'OTEL_OPENOBSERVE_ENDPOINT',
          'OTEL_OPENOBSERVE_AUTH',
          'OTEL_OPENOBSERVE_STREAM',
        ],
        note: 'exporters/openobserve.yaml; monitoring UI is separate.',
      },
      {
        id: 'signoz',
        label: 'SigNoz OTLP',
        envKeys: ['OTEL_SINK_ENDPOINT'],
        note: 'exporters/signoz.yaml; install SigNoz (or Cloud) yourself, then point the endpoint.',
      },
      {
        id: 'grafana',
        label: 'Grafana OTLP / LGTM',
        envKeys: ['OTEL_SINK_ENDPOINT'],
        note: 'exporters/grafana.yaml; lite UI via compose.monitoring.lgtm.yaml.',
      },
    ],
  },
  {
    id: 'langfuse',
    kind: 'toggle',
    envKey: EnvKey.LANGFUSE_ENABLED,
    label: 'Langfuse tracing',
    defaultDeclared: false,
    backendOwnership: 'lucent',
  },
  {
    id: 'metrics',
    kind: 'toggle',
    envKey: EnvKey.METRICS_ENABLED,
    label: 'Prometheus /metrics',
    defaultDeclared: true,
    backendOwnership: 'lucent',
  },
  {
    id: 'worker_mode',
    kind: 'choice',
    envKey: EnvKey.WORKER_MODE,
    label: 'Worker mode',
    nestModule: 'AppModule (api vs worker role)',
    choices: ['full', 'api', 'worker'] as const,
    defaultDeclared: 'full',
    backendOwnership: 'lucent',
    profilesByChoice: {
      full: null,
      api: null,
      worker: 'worker',
    },
  },
] as const;

export type CapabilityDeclarationSidecarBackend = {
  id: string;
  label: string;
  envKeys: string[];
  note?: string;
};

export type CapabilityDeclaration = {
  id: string;
  kind: CapabilityKind;
  label: string;
  envKey: string;
  /** Toggle: boolean. Choice: selected value (may be empty string). */
  declared: boolean | string;
  /**
   * Runtime posture for operators / UIs:
   * active | inactive | degraded | blocked (see status-messages.ts).
   */
  status: CapabilityRuntimeStatus;
  /** Always-present operator-facing explanation. */
  operatorMessage: string;
  /** End-user facing hint when the off/degraded state is user-visible. */
  userMessage: string | null;
  /** How to enable or leave degraded mode; null when already healthy. */
  enableHint: string | null;
  /** Catalog note (installers / advanced ops). */
  note?: string;
  /** Resolved active compose profile for this declaration, if any. */
  composeProfile?: string;
  /** When a choice maps to multiple profiles. */
  composeProfiles?: string[];
  nestModule?: string;
  backendOwnership?: CapabilityBackendOwnership;
  choices?: string[];
  requires?: string[];
  conflicts?: string[];
  sidecarBackends?: CapabilityDeclarationSidecarBackend[];
};

function normalizeProfileMapping(
  mapping: ComposeProfileMapping | undefined,
): string[] {
  if (mapping === undefined || mapping === null) {
    return [];
  }
  if (typeof mapping === 'string') {
    return mapping.length > 0 ? [mapping] : [];
  }
  return [...mapping].filter((name) => name.length > 0);
}

/**
 * Resolve which compose profile names should be active for a slot given its
 * declared value (toggle on → fixed profile; choice → profilesByChoice).
 */
export function resolveSlotComposeProfiles(
  slot: CapabilitySlot,
  declared: boolean | string,
): string[] {
  if (slot.kind === 'toggle') {
    if (declared !== true) {
      return [];
    }
    return slot.composeProfile ? [slot.composeProfile] : [];
  }

  if (slot.profilesByChoice !== undefined && typeof declared === 'string') {
    const mapped = slot.profilesByChoice[declared];
    return normalizeProfileMapping(mapped);
  }

  return slot.composeProfile ? [slot.composeProfile] : [];
}

/** Every compose profile name the catalog can ever activate. */
export function collectCatalogComposeProfiles(
  catalog: readonly CapabilitySlot[] = CAPABILITY_CATALOG,
): string[] {
  const names = new Set<string>();
  for (const slot of catalog) {
    for (const name of normalizeProfileMapping(slot.composeProfile ?? null)) {
      names.add(name);
    }
    if (slot.profilesByChoice !== undefined) {
      for (const mapped of Object.values(slot.profilesByChoice)) {
        for (const name of normalizeProfileMapping(mapped)) {
          names.add(name);
        }
      }
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

export type CapabilityCatalogDocument = {
  version: 1;
  slots: CapabilityCatalogSlotJson[];
  exemptComposeProfiles: string[];
  /**
   * Wire protocols for user-configured models (`MODEL_PROTOCOLS`).
   * Filled by `export:capabilities`; empty when built in-process without models.
   */
  modelProtocols?: string[];
  /**
   * JSON Schema for `validatedEnvSchema` (field shapes only; cross-field
   * `check` rules stay in zod / doctor). Filled by `export:capabilities`.
   */
  envJsonSchema?: Record<string, unknown>;
  /** Self-host presets (`lite` / `standard` / `full`). Filled by export. */
  presets?: Array<{
    id: string;
    label: string;
    description: string;
    values: Record<string, string | boolean>;
    composeProfiles: string[];
  }>;
};

export type CapabilityCatalogSlotJson = {
  id: string;
  kind: CapabilityKind;
  envKey: string;
  label: string;
  defaultDeclared: string | boolean;
  composeProfile?: string;
  profilesByChoice?: Record<string, string | string[] | null>;
  nestModule?: string;
  choices?: string[];
  backendOwnership?: CapabilityBackendOwnership;
  requires?: string[];
  conflicts?: string[];
  sidecarBackends?: CapabilityDeclarationSidecarBackend[];
  note?: string;
};

/**
 * Stable JSON document for installers / CI (`docs/reference/generated/capabilities.json`).
 * Hand-editing the generated file is forbidden — regenerate from this catalog.
 */
export function buildCapabilityCatalogDocument(
  catalog: readonly CapabilitySlot[] = CAPABILITY_CATALOG,
  exempt: readonly string[] = CAPABILITY_EXEMPT_COMPOSE_PROFILES,
): CapabilityCatalogDocument {
  return {
    version: 1,
    exemptComposeProfiles: [...exempt],
    slots: catalog.map((slot) => serializeSlot(slot)),
  };
}

function serializeSlot(slot: CapabilitySlot): CapabilityCatalogSlotJson {
  const profilesByChoice =
    slot.profilesByChoice === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(slot.profilesByChoice).map(([value, mapped]) => [
            value,
            serializeProfileMapping(mapped),
          ]),
        );

  return {
    id: slot.id,
    kind: slot.kind,
    envKey: slot.envKey,
    label: slot.label,
    defaultDeclared: slot.defaultDeclared,
    ...(slot.composeProfile === undefined
      ? {}
      : { composeProfile: slot.composeProfile }),
    ...(profilesByChoice === undefined ? {} : { profilesByChoice }),
    ...(slot.nestModule === undefined ? {} : { nestModule: slot.nestModule }),
    ...(slot.choices === undefined ? {} : { choices: [...slot.choices] }),
    ...(slot.backendOwnership === undefined
      ? {}
      : { backendOwnership: slot.backendOwnership }),
    ...(slot.requires === undefined ? {} : { requires: [...slot.requires] }),
    ...(slot.conflicts === undefined ? {} : { conflicts: [...slot.conflicts] }),
    ...(slot.sidecarBackends === undefined
      ? {}
      : {
          sidecarBackends: slot.sidecarBackends.map((backend) => ({
            id: backend.id,
            label: backend.label,
            envKeys: [...backend.envKeys],
            ...(backend.note === undefined ? {} : { note: backend.note }),
          })),
        }),
    ...(slot.note === undefined ? {} : { note: slot.note }),
  };
}

function serializeProfileMapping(
  mapped: ComposeProfileMapping,
): string | string[] | null {
  if (mapped === null) {
    return null;
  }
  if (typeof mapped === 'string') {
    return mapped;
  }
  return [...mapped];
}

function readDeclaredValue(
  slot: CapabilitySlot,
  values: Partial<Record<string, string | boolean | undefined>>,
): boolean | string {
  const raw = values[slot.envKey];
  if (slot.kind === 'toggle') {
    if (raw === undefined || raw === '') {
      return slot.defaultDeclared;
    }
    if (typeof raw === 'boolean') {
      return raw;
    }
    return raw === 'true';
  }
  if (raw === undefined) {
    return slot.defaultDeclared;
  }
  return typeof raw === 'boolean' ? String(raw) : raw;
}

/**
 * `requires` entries are catalog ids (`otel`) or `id=value` (`ai=openai-compatible`).
 * Empty-string choice values count as off.
 */
export function isRequirementMet(
  requirement: string,
  byId: ReadonlyMap<string, boolean | string>,
): boolean {
  const eq = requirement.indexOf('=');
  if (eq === -1) {
    const declared = byId.get(requirement);
    if (declared === undefined) {
      return false;
    }
    if (typeof declared === 'boolean') {
      return declared;
    }
    return declared.length > 0;
  }
  const id = requirement.slice(0, eq);
  const expected = requirement.slice(eq + 1);
  return byId.get(id) === expected;
}

/**
 * Resolve the catalog against a flat env/runtime value map.
 * Toggle slots treat only the string `'true'` as on (Nest/zod convention).
 * Compose profiles are omitted when `requires` are unmet (e.g. otel off →
 * no `observability` profile from a bundled exporter choice).
 */
export function resolveCapabilityDeclarations(
  values: Partial<Record<string, string | boolean | undefined>>,
): CapabilityDeclaration[] {
  const declaredById = new Map<string, boolean | string>();
  for (const slot of CAPABILITY_CATALOG) {
    declaredById.set(slot.id, readDeclaredValue(slot, values));
  }

  return CAPABILITY_CATALOG.map((slot) => {
    const declared = declaredById.get(slot.id) ?? slot.defaultDeclared;
    const requirementsMet = (slot.requires ?? []).every((requirement) =>
      isRequirementMet(requirement, declaredById),
    );
    const profiles = requirementsMet
      ? resolveSlotComposeProfiles(slot, declared)
      : [];
    const primaryProfile = profiles[0];
    const messages = buildCapabilityStatusMessages({
      id: slot.id,
      kind: slot.kind,
      envKey: slot.envKey,
      label: slot.label,
      declared,
      requirementsMet,
      ...(slot.note === undefined ? {} : { note: slot.note }),
    });

    return {
      id: slot.id,
      kind: slot.kind,
      label: slot.label,
      envKey: slot.envKey,
      declared,
      status: messages.status,
      operatorMessage: messages.operatorMessage,
      userMessage: messages.userMessage,
      enableHint: messages.enableHint,
      ...(slot.note === undefined ? {} : { note: slot.note }),
      ...(primaryProfile === undefined
        ? {}
        : { composeProfile: primaryProfile }),
      ...(profiles.length > 1 ? { composeProfiles: profiles } : {}),
      ...(slot.nestModule === undefined ? {} : { nestModule: slot.nestModule }),
      ...(slot.backendOwnership === undefined
        ? {}
        : { backendOwnership: slot.backendOwnership }),
      ...(slot.choices === undefined ? {} : { choices: [...slot.choices] }),
      ...(slot.requires === undefined ? {} : { requires: [...slot.requires] }),
      ...(slot.conflicts === undefined
        ? {}
        : { conflicts: [...slot.conflicts] }),
      ...(slot.sidecarBackends === undefined
        ? {}
        : {
            sidecarBackends: slot.sidecarBackends.map((backend) => ({
              id: backend.id,
              label: backend.label,
              envKeys: [...backend.envKeys],
              ...(backend.note === undefined ? {} : { note: backend.note }),
            })),
          }),
    };
  });
}

/**
 * Flatten active compose profiles from a resolved declaration list
 * (for doctor / forge). Exempt ops profiles are not included.
 */
export function collectActiveComposeProfiles(
  declarations: readonly CapabilityDeclaration[],
): string[] {
  const names = new Set<string>();
  for (const declaration of declarations) {
    if (declaration.composeProfile) {
      names.add(declaration.composeProfile);
    }
    for (const name of declaration.composeProfiles ?? []) {
      names.add(name);
    }
  }
  return [...names].sort();
}
