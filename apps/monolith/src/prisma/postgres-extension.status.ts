/**
 * Human-facing posture for Postgres extension presence, conditioned on
 * VECTOR_PROVIDER (pgvector needs `vector`; external stores do not).
 */
import type { CapabilityRuntimeStatus } from '../config/capabilities/status-messages.js';
import type {
  PostgresExtensionName,
  PostgresExtensionProbeResult,
} from './postgres-extension.probe.js';

export type VectorProviderChoice =
  'pgvector' | 'milvus' | 'qdrant' | 'chroma' | 'none';

export type PostgresExtensionRow = {
  name: PostgresExtensionName;
  present: boolean;
  /** Why this extension matters for Lucent. */
  role: string;
};

export type PostgresExtensionsStatus = {
  status: CapabilityRuntimeStatus;
  operatorMessage: string;
  userMessage: string | null;
  enableHint: string | null;
  extensions: PostgresExtensionRow[];
};

const ROLES: Record<PostgresExtensionName, string> = {
  vector:
    'pgvector embeddings for Lucent assistant passage search when VECTOR_PROVIDER=pgvector',
  pg_trgm:
    'Trigram GIN indexes (Prisma migrations CREATE EXTENSION + gin_trgm_ops)',
  zhparser:
    'Optional Chinese full-text parser; app medicine search uses ILIKE/contains without it',
};

/**
 * Derive admin/doctor messaging from a probe result + selected vector provider.
 */
export function buildPostgresExtensionsStatus(
  probe: PostgresExtensionProbeResult,
  vectorProvider: string,
): PostgresExtensionsStatus {
  const provider = normalizeVectorProvider(vectorProvider);
  const extensions: PostgresExtensionRow[] = (
    ['vector', 'pg_trgm', 'zhparser'] as const
  ).map((name) => ({
    name,
    present: probe.extensions[name],
    role: ROLES[name],
  }));

  if (!probe.ok) {
    return {
      status: 'blocked',
      operatorMessage: `Could not read pg_extension (${probe.errorMessage ?? 'unknown error'}). Database may be unreachable.`,
      userMessage: null,
      enableHint:
        'Fix DATABASE_URL / network, then refresh admin dependencies or restart.',
      extensions,
    };
  }

  const missing: string[] = [];
  const notes: string[] = [];

  if (!probe.extensions.pg_trgm) {
    missing.push('pg_trgm');
    notes.push(
      'pg_trgm missing: Prisma migrations that create gin_trgm_ops indexes will fail until CREATE EXTENSION pg_trgm.',
    );
  }

  if (provider === 'pgvector' && !probe.extensions.vector) {
    missing.push('vector');
    notes.push(
      'vector missing while VECTOR_PROVIDER=pgvector: DrugBank / passage vector search will soft-degrade.',
    );
  }

  if (!probe.extensions.zhparser) {
    notes.push(
      'zhparser missing: optional Chinese FTS config only; ILIKE medicine search still works on plain Postgres.',
    );
  }

  if (missing.includes('pg_trgm')) {
    return {
      status: 'blocked',
      operatorMessage: notes.join(' '),
      userMessage: null,
      enableHint:
        'On the Lucent database: CREATE EXTENSION IF NOT EXISTS pg_trgm; (contrib). Prefer lucent-db image or any Postgres with contrib.',
      extensions,
    };
  }

  if (missing.includes('vector')) {
    return {
      status: 'degraded',
      operatorMessage: notes.join(' '),
      userMessage:
        'Semantic medicine passage search is unavailable on this deployment.',
      enableHint:
        'Install pgvector (CREATE EXTENSION vector) or set VECTOR_PROVIDER to milvus|qdrant|chroma|none.',
      extensions,
    };
  }

  if (!probe.extensions.zhparser) {
    return {
      status: 'degraded',
      operatorMessage: notes.join(' '),
      userMessage: null,
      enableHint:
        'Optional: use lucent-db image or CREATE EXTENSION zhparser for Chinese FTS configs. Not required for core search.',
      extensions,
    };
  }

  return {
    status: 'active',
    operatorMessage:
      'Postgres extensions vector, pg_trgm, and zhparser are present.',
    userMessage: null,
    enableHint: null,
    extensions,
  };
}

export function normalizeVectorProvider(value: string): VectorProviderChoice {
  switch (value.trim()) {
    case 'milvus':
    case 'qdrant':
    case 'chroma':
    case 'none':
    case 'pgvector':
      return value.trim() as VectorProviderChoice;
    default:
      return 'pgvector';
  }
}
