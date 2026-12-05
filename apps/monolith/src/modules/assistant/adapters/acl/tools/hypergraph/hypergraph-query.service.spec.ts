import { errAsync, okAsync } from '../../../../../../common/result/index.js';
import { EnvKey } from '../../../../../../config/env/env-keys.enum.js';
import type { RuntimeConfigPort } from '../../../../../../config/runtime/runtime-config.types.js';
import type { AssistantToolExecutionContext } from '../../../../application/ports/assistant.js';
import type {
  HypergraphAvailability,
  HypergraphCallFailure,
  HypergraphQueryOutcome,
} from '../../../../application/ports/hypergraph.js';
import { AssistantToolHypergraphQueryService } from './hypergraph-query.service.js';

const OK_OUTCOME: HypergraphQueryOutcome = {
  columns: ['drug', 'target'],
  rows: [{ drug: 'Lepirudin', target: 'Prothrombin' }],
  evidence: [],
  truncated: false,
  elapsedMs: 9,
};

function rejection(detail: string): HypergraphCallFailure {
  return {
    kind: 'rejected',
    reason: detail,
    code: 3,
    errorKind: 'SYNTAX_ERROR',
    detail,
  };
}

function unavailable(detail: string | null): HypergraphCallFailure {
  return {
    kind: 'unreachable',
    reason: 'Knowledge hypergraph service is unreachable.',
    code: 14,
    errorKind: 'STORE_UNAVAILABLE',
    detail,
  };
}

function buildContext(
  toolArgs: Record<string, unknown> | undefined,
): AssistantToolExecutionContext {
  return {
    userId: 'user-1',
    locale: 'zh-CN',
    userMessage: '华法林对凝血酶的作用与物种',
    ...(toolArgs == null ? {} : { toolArgs }),
  } as AssistantToolExecutionContext;
}

function buildService(options: {
  enabled?: boolean;
  query?: HypergraphAvailability['query'];
  maxLimit?: number;
}): AssistantToolHypergraphQueryService {
  const client = {
    isEnabled: () => options.enabled ?? true,
    buildDisabledFailure: () => unavailable(null),
    query: options.query ?? (() => okAsync(OK_OUTCOME)),
    health: () => errAsync(unavailable(null)),
  } as unknown as HypergraphAvailability;

  const runtimeConfig = {
    getSnapshot: () => ({
      values: {
        [EnvKey.HYPERGRAPH_MAX_LIMIT]: options.maxLimit ?? 100,
      },
    }),
  } as unknown as RuntimeConfigPort;

  return new AssistantToolHypergraphQueryService(client, runtimeConfig);
}

describe('AssistantToolHypergraphQueryService', () => {
  it('returns the rows and the executed statement when the query runs', async () => {
    const service = buildService({});

    const envelope = await service.queryHypergraph(
      buildContext({
        typeql: 'match $d isa drug, has name $dn; $dn == ?drug;',
        params: { drug: 'Lepirudin' },
      }),
    );

    expect(envelope.coverage.status).toBe('complete');
    expect(envelope.result['rows']).toEqual([
      { drug: 'Lepirudin', target: 'Prothrombin' },
    ]);
    expect(envelope.result['typeql']).toBe(
      'match $d isa drug, has name $dn; $dn == ?drug;',
    );
    expect(envelope.query).toEqual({
      typeql: 'match $d isa drug, has name $dn; $dn == ?drug;',
      params: { drug: 'Lepirudin' },
      limit: 25,
      requestedLimit: null,
      limitCapped: false,
    });
  });

  it('reports rows without a source article as uncited rather than verified', async () => {
    const service = buildService({});

    const envelope = await service.queryHypergraph(
      buildContext({ typeql: 'match $d isa drug;' }),
    );

    expect(envelope.result['verifiability']).toBe('uncited');
    expect(envelope.result['evidenceCount']).toBe(0);
  });

  it('marks rows citable once the statement projects evidence', async () => {
    const service = buildService({
      query: () =>
        okAsync({
          ...OK_OUTCOME,
          evidence: [{ pubmed_id: '12345678' }],
        }),
    });

    const envelope = await service.queryHypergraph(
      buildContext({ typeql: 'match $d isa drug;' }),
    );

    expect(envelope.result['verifiability']).toBe('citable');
    expect(envelope.result['evidenceCount']).toBe(1);
  });

  it('says a rejected statement is rewritable and keeps the server wording', async () => {
    const service = buildService({
      query: () => errAsync(rejection("[INF2] Type label 'nope' not found.")),
    });

    const envelope = await service.queryHypergraph(
      buildContext({ typeql: 'match $d isa drug, has nope $x;' }),
    );

    expect(envelope.result['rewritable']).toBe(true);
    expect(envelope.result['errorKind']).toBe('SYNTAX_ERROR');
    expect(envelope.result['lastError']).toBe(
      "[INF2] Type label 'nope' not found.",
    );
    expect(envelope.coverage.status).toBe('empty');
    expect(envelope.result['verifiability']).toBe('unavailable');
    expect(envelope.coverage.reason).toContain('refused this statement');
  });

  it('says an unreachable store is unavailable, not a statement problem', async () => {
    const service = buildService({
      query: () => errAsync(unavailable('connection refused')),
    });

    const envelope = await service.queryHypergraph(
      buildContext({ typeql: 'match $d isa drug;' }),
    );

    expect(envelope.result['rewritable']).toBe(false);
    expect(envelope.coverage.reason).toContain('unavailable');
  });

  it('reports the tool as unconfigured when the sidecar switch is off', async () => {
    const service = buildService({ enabled: false });

    const envelope = await service.queryHypergraph(
      buildContext({ typeql: 'match $d isa drug;' }),
    );

    expect(envelope.result['verifiability']).toBe('unavailable');
    expect(envelope.coverage.reason).toContain('not configured');
  });

  it('refuses an empty statement before reaching the sidecar', async () => {
    const calls: unknown[] = [];
    const service = buildService({
      query: (input) => {
        calls.push(input);
        return okAsync(OK_OUTCOME);
      },
    });

    const envelope = await service.queryHypergraph(
      buildContext({ typeql: '  ' }),
    );

    expect(envelope.coverage.status).toBe('empty');
    expect(envelope.coverage.reason).toContain('"typeql" must not be empty');
    expect(calls).toEqual([]);
  });

  it('clamps an oversized limit and states it in the envelope', async () => {
    const service = buildService({ maxLimit: 50 });

    const envelope = await service.queryHypergraph(
      buildContext({ typeql: 'match $d isa drug;', limit: 500 }),
    );

    expect(envelope.query['limit']).toBe(50);
    expect(envelope.query['requestedLimit']).toBe(500);
    expect(envelope.ambiguities).toEqual([
      'Requested 500 rows, but the hypergraph query returns at most 50 rows.',
    ]);
  });

  it('drops non-scalar parameter values instead of forwarding them', async () => {
    let seen: Record<string, string> | undefined;
    const service = buildService({
      query: (input) => {
        seen = { ...input.params };
        return okAsync(OK_OUTCOME);
      },
    });

    await service.queryHypergraph(
      buildContext({
        typeql: 'match $d isa drug, has name $dn; $dn == ?drug;',
        params: {
          drug: 'Lepirudin',
          year: 2020,
          nested: { a: 1 },
          many: ['a'],
        },
      }),
    );

    // 数字按文本传给服务端（渲染时保持数字语义），对象与数组没有字面量形态，直接丢。
    expect(seen).toEqual({ drug: 'Lepirudin', year: '2020' });
  });
});
