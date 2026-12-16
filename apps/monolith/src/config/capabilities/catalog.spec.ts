import { describe, expect, it } from 'vitest';
import { EnvKey } from '../env/env-keys.enum.js';
import {
  buildCapabilityCatalogDocument,
  CAPABILITY_CATALOG,
  CAPABILITY_EXEMPT_COMPOSE_PROFILES,
  collectActiveComposeProfiles,
  collectCatalogComposeProfiles,
  resolveCapabilityDeclarations,
} from './catalog.js';

describe('capability catalog', () => {
  it('lists toggle and choice slots without duplicate ids', () => {
    const ids = CAPABILITY_CATALOG.map((slot) => slot.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CAPABILITY_CATALOG.some((s) => s.kind === 'toggle')).toBe(true);
    expect(CAPABILITY_CATALOG.some((s) => s.kind === 'choice')).toBe(true);
  });

  it('keeps exempt compose profiles out of catalog slot profiles', () => {
    const catalogProfiles = new Set(collectCatalogComposeProfiles());
    for (const exempt of CAPABILITY_EXEMPT_COMPOSE_PROFILES) {
      expect(catalogProfiles.has(exempt)).toBe(false);
    }
  });

  it('serializes a stable capabilities document for installers', () => {
    const doc = buildCapabilityCatalogDocument();
    expect(doc.version).toBe(1);
    expect(doc.slots.map((s) => s.id)).toEqual(
      CAPABILITY_CATALOG.map((s) => s.id),
    );
    expect(doc.exemptComposeProfiles).toEqual([
      ...CAPABILITY_EXEMPT_COMPOSE_PROFILES,
    ]);
    expect(doc.slots.find((s) => s.id === 'storage')?.profilesByChoice).toEqual(
      {
        s3: 'rustfs',
        'tencent-cos': null,
        'ali-oss': null,
        local: null,
      },
    );
    expect(doc.slots.find((s) => s.id === 'ai')?.note).toMatch(
      /modelProtocols/,
    );
  });

  it('resolves toggles and choices from env overlay', () => {
    const declared = resolveCapabilityDeclarations({
      [EnvKey.LIGHTRAG_ENABLED]: 'true',
      [EnvKey.STORAGE_PROVIDER]: 'local',
      [EnvKey.PUSH_PROVIDER]: 'none',
      [EnvKey.ADMIN_API_ENABLED]: 'true',
      [EnvKey.OTEL_ENABLED]: 'true',
      [EnvKey.OTEL_EXPORTER_MODE]: 'external',
    });

    expect(declared.find((c) => c.id === 'lightrag')?.declared).toBe(true);
    expect(declared.find((c) => c.id === 'storage')?.declared).toBe('local');
    expect(declared.find((c) => c.id === 'storage')?.composeProfile).toBe(
      undefined,
    );
    expect(declared.find((c) => c.id === 'push')?.declared).toBe('none');
    expect(declared.find((c) => c.id === 'admin_api')?.declared).toBe(true);
    expect(declared.find((c) => c.id === 'otel_exporter')?.composeProfile).toBe(
      undefined,
    );
  });

  it('maps storage s3 and bundled otel to compose profiles', () => {
    const declared = resolveCapabilityDeclarations({
      [EnvKey.STORAGE_PROVIDER]: 's3',
      [EnvKey.OTEL_ENABLED]: 'true',
      [EnvKey.OTEL_EXPORTER_MODE]: 'bundled',
      [EnvKey.WORKER_MODE]: 'worker',
    });

    expect(declared.find((c) => c.id === 'storage')?.composeProfile).toBe(
      'rustfs',
    );
    expect(declared.find((c) => c.id === 'otel_exporter')?.composeProfile).toBe(
      'observability',
    );
    expect(declared.find((c) => c.id === 'worker_mode')?.composeProfile).toBe(
      'worker',
    );
    expect(collectActiveComposeProfiles(declared)).toEqual(
      expect.arrayContaining(['rustfs', 'observability', 'worker']),
    );
  });

  it('omits otel profile when SDK is off even if exporter is bundled', () => {
    const otelOff = resolveCapabilityDeclarations({
      [EnvKey.OTEL_ENABLED]: 'false',
      [EnvKey.OTEL_EXPORTER_MODE]: 'bundled',
    });
    const exporter = otelOff.find((c) => c.id === 'otel_exporter');
    expect(exporter?.declared).toBe('bundled');
    expect(exporter?.composeProfile).toBeUndefined();
    expect(exporter?.requires).toEqual(['otel']);
  });

  it('declares LightRAG sidecar backends', () => {
    const slot = CAPABILITY_CATALOG.find((s) => s.id === 'lightrag');
    expect(slot?.backendOwnership).toBe('sidecar');
    expect(slot?.sidecarBackends?.map((b) => b.id)).toEqual([
      'pg-table',
      'neo4j-graph',
      'memgraph-graph',
      'milvus-vector',
      'qdrant-vector',
      'chroma-vector',
    ]);
  });

  it('declares Semantica official graph sidecar backends', () => {
    const slot = CAPABILITY_CATALOG.find((s) => s.id === 'semantica');
    expect(slot?.backendOwnership).toBe('sidecar');
    expect(slot?.sidecarBackends?.map((b) => b.id)).toEqual([
      'neo4j-graph',
      'falkordb-graph',
      'apache-age',
      'amazon-neptune',
      'byo-url',
    ]);
  });

  it('maps semantica and hypergraph toggles to main compose profiles', () => {
    const declared = resolveCapabilityDeclarations({
      [EnvKey.SEMANTICA_ENABLED]: 'true',
      [EnvKey.HYPERGRAPH_ENABLED]: 'true',
    });
    expect(declared.find((c) => c.id === 'semantica')?.composeProfile).toBe(
      'semantica',
    );
    expect(declared.find((c) => c.id === 'hypergraph')?.composeProfile).toBe(
      'hypergraph',
    );
  });

  it('declares observability sink choices for bundled collector', () => {
    const slot = CAPABILITY_CATALOG.find((s) => s.id === 'observability_sink');
    expect(slot?.choices).toEqual(['openobserve', 'signoz', 'grafana']);
    const declared = resolveCapabilityDeclarations({
      [EnvKey.OTEL_ENABLED]: 'true',
      [EnvKey.OTEL_EXPORTER_MODE]: 'bundled',
      [EnvKey.OBSERVABILITY_SINK]: 'grafana',
    });
    expect(declared.find((c) => c.id === 'observability_sink')?.declared).toBe(
      'grafana',
    );
  });

  it('accepts boolean snapshot overrides for toggles', () => {
    const declared = resolveCapabilityDeclarations({
      [EnvKey.MEM0_ENABLED]: false,
    });
    expect(declared.find((c) => c.id === 'mem0')?.declared).toBe(false);
  });

  it('maps reverse_proxy choices to exclusive compose profiles', () => {
    const slot = CAPABILITY_CATALOG.find((s) => s.id === 'reverse_proxy');
    expect(slot?.choices).toEqual(['none', 'caddy', 'traefik', 'nginx']);
    expect(slot?.profilesByChoice).toEqual({
      none: null,
      caddy: 'caddy',
      traefik: 'traefik',
      nginx: 'nginx',
    });

    const none = resolveCapabilityDeclarations({
      [EnvKey.REVERSE_PROXY]: 'none',
    });
    expect(none.find((c) => c.id === 'reverse_proxy')?.composeProfile).toBe(
      undefined,
    );

    const caddy = resolveCapabilityDeclarations({
      [EnvKey.REVERSE_PROXY]: 'caddy',
    });
    expect(caddy.find((c) => c.id === 'reverse_proxy')?.composeProfile).toBe(
      'caddy',
    );
    expect(collectActiveComposeProfiles(caddy)).toContain('caddy');
  });
});
