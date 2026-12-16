import { toolDisabledMessage } from '../../../../config/capabilities/status-messages.js';
import { AssistantPolicyService } from './policy.js';
import type { AssistantRuntimeCapabilities } from '../ports/assistant.js';

describe('AssistantPolicyService', () => {
  const service = new AssistantPolicyService();

  it('derives executable tools from foundation and user settings', () => {
    const policy = service.evaluate(
      {
        phase: 'foundation',
        chatModelConfigured: true,
        interactiveChatReady: true,
        langGraphReady: true,
        ragEnabled: true,
        retrievalAvailable: true,
        oagAvailable: true,
        hypergraphAvailable: true,
        memoryAvailable: true,
        graphNodeNames: ['prepare_context', 'respond'],
        toolNames: [
          'get_today_records',
          'get_records_by_date',
          'get_records_by_range',
          'get_today_summary',
          'get_report_summary',
          'get_today_summaries',
          'get_report_summaries',
          'get_user_profile',
          'get_user_settings',
          'get_medicines',
          'get_sleep_summary',
          'get_meal_digest',
          'search_cn_products',
          'get_cn_product_detail',
          'search_cn_knowledge',
          'resolve_drugbank',
          'get_drugbank_detail',
          'search_drugbank',
          'search_adverse_reactions',
          'reason_ontology',
          'reason_rules',
          'query_hypergraph',
          'create_record_draft',
          'update_record_draft',
          'delete_record_draft',
          'update_settings_draft',
        ],
        implementedToolNames: [
          'get_today_records',
          'get_records_by_date',
          'get_records_by_range',
          'get_today_summary',
          'get_report_summary',
          'get_today_summaries',
          'get_report_summaries',
          'get_user_profile',
          'get_user_settings',
          'get_medicines',
          'get_sleep_summary',
          'get_meal_digest',
          'search_cn_products',
          'get_cn_product_detail',
          'search_cn_knowledge',
          'resolve_drugbank',
          'get_drugbank_detail',
          'search_drugbank',
          'search_adverse_reactions',
          'reason_ontology',
          'reason_rules',
          'query_hypergraph',
          'create_record_draft',
          'update_record_draft',
          'delete_record_draft',
          'update_settings_draft',
        ],
        contextSources: [
          'health_profile',
          'daily_records',
          'sleep_records',
          'current_medicines',
        ],
      },
      {
        digestEnabled: true,
        dataSharingConsent: false,
        assistantEnabled: true,
        assistantMemoryEnabled: false,
        assistantContext: {
          healthProfile: true,
          records: false,
          sleepRecords: true,
          currentMedicines: true,
        },
        updatedAt: '2026-06-17T12:00:00.000Z',
        passwordReauthenticationRequired: true,
      },
    );

    expect(policy.interactiveChatReady).toBe(true);
    expect(policy.enabledContextSources).toEqual([
      'health_profile',
      'sleep_records',
      'current_medicines',
    ]);
    expect(policy.contextPermittedToolNames).toEqual([
      'get_today_summary',
      'get_report_summary',
      'get_today_summaries',
      'get_report_summaries',
      'get_user_profile',
      'get_user_settings',
      'get_medicines',
      'get_sleep_summary',
      'search_cn_products',
      'get_cn_product_detail',
      'search_cn_knowledge',
      'resolve_drugbank',
      'get_drugbank_detail',
      'search_drugbank',
      'search_adverse_reactions',
      'reason_ontology',
      'reason_rules',
      'query_hypergraph',
      'create_record_draft',
      'update_settings_draft',
    ]);
    expect(policy.executableToolNames).toEqual([
      'get_today_summary',
      'get_report_summary',
      'get_today_summaries',
      'get_report_summaries',
      'get_user_profile',
      'get_user_settings',
      'get_medicines',
      'get_sleep_summary',
      'search_cn_products',
      'get_cn_product_detail',
      'search_cn_knowledge',
      'resolve_drugbank',
      'get_drugbank_detail',
      'search_drugbank',
      'search_adverse_reactions',
      'reason_ontology',
      'reason_rules',
      'query_hypergraph',
      'create_record_draft',
      'update_settings_draft',
    ]);
    expect(
      policy.toolCapabilities.map(
        ({ disabledMessage: _message, ...rest }) => rest,
      ),
    ).toEqual([
      {
        name: 'get_today_records',
        requiredContextSources: ['daily_records'],
        permittedByUser: false,
        implemented: true,
        enabled: false,
        disabledReason: 'context_disabled',
      },
      {
        name: 'get_records_by_date',
        requiredContextSources: ['daily_records'],
        permittedByUser: false,
        implemented: true,
        enabled: false,
        disabledReason: 'context_disabled',
      },
      {
        name: 'get_records_by_range',
        requiredContextSources: ['daily_records'],
        permittedByUser: false,
        implemented: true,
        enabled: false,
        disabledReason: 'context_disabled',
      },
      {
        name: 'get_today_summary',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_report_summary',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_today_summaries',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_report_summaries',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_user_profile',
        requiredContextSources: ['health_profile'],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_user_settings',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_medicines',
        requiredContextSources: ['current_medicines'],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_sleep_summary',
        requiredContextSources: ['sleep_records'],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_meal_digest',
        requiredContextSources: ['daily_records'],
        permittedByUser: false,
        implemented: true,
        enabled: false,
        disabledReason: 'context_disabled',
      },
      {
        name: 'search_cn_products',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_cn_product_detail',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'search_cn_knowledge',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'resolve_drugbank',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'get_drugbank_detail',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'search_drugbank',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'search_adverse_reactions',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'reason_ontology',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'reason_rules',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'query_hypergraph',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'create_record_draft',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
      {
        name: 'update_record_draft',
        requiredContextSources: ['daily_records'],
        permittedByUser: false,
        implemented: true,
        enabled: false,
        disabledReason: 'context_disabled',
      },
      {
        name: 'delete_record_draft',
        requiredContextSources: ['daily_records'],
        permittedByUser: false,
        implemented: true,
        enabled: false,
        disabledReason: 'context_disabled',
      },
      {
        name: 'update_settings_draft',
        requiredContextSources: [],
        permittedByUser: true,
        implemented: true,
        enabled: true,
        disabledReason: null,
      },
    ]);
    for (const capability of policy.toolCapabilities) {
      expect(capability.disabledMessage).toBe(
        toolDisabledMessage(capability.disabledReason),
      );
    }
  });

  // ── Edge cases ────────────────────────────────────────────────────────

  const ALL_TOOLS = [
    'get_today_records',
    'get_records_by_date',
    'get_records_by_range',
    'get_today_summary',
    'get_report_summary',
    'get_today_summaries',
    'get_report_summaries',
    'get_user_profile',
    'get_user_settings',
    'get_medicines',
    'get_sleep_summary',
    'get_meal_digest',
    'search_cn_products',
    'get_cn_product_detail',
    'search_cn_knowledge',
    'resolve_drugbank',
    'get_drugbank_detail',
    'search_drugbank',
    'search_adverse_reactions',
    'reason_ontology',
    'reason_rules',
    'query_hypergraph',
    'create_record_draft',
    'update_record_draft',
    'delete_record_draft',
    'update_settings_draft',
  ] as const;

  function buildFoundation(
    overrides: Partial<Omit<AssistantRuntimeCapabilities, 'phase'>> = {},
  ): AssistantRuntimeCapabilities {
    return {
      phase: 'foundation',
      chatModelConfigured: true,
      interactiveChatReady: true,
      langGraphReady: true,
      ragEnabled: true,
      retrievalAvailable: true,
      oagAvailable: true,
      hypergraphAvailable: true,
      memoryAvailable: true,
      graphNodeNames: ['prepare_context', 'respond'],
      toolNames: [...ALL_TOOLS],
      implementedToolNames: [...ALL_TOOLS],
      contextSources: [
        'health_profile',
        'daily_records',
        'sleep_records',
        'current_medicines',
      ],
      ...overrides,
    };
  }

  function buildSettings(
    overrides: Partial<{
      digestEnabled: boolean;
      dataSharingConsent: boolean;
      assistantEnabled: boolean;
      assistantMemoryEnabled: boolean;
      healthProfile: boolean;
      records: boolean;
      sleepRecords: boolean;
      currentMedicines: boolean;
    }> = {},
  ) {
    const { healthProfile, records, sleepRecords, currentMedicines, ...rest } =
      overrides;
    return {
      digestEnabled: true,
      dataSharingConsent: false,
      assistantEnabled: true,
      assistantMemoryEnabled: false,
      assistantContext: {
        healthProfile: healthProfile ?? true,
        records: records ?? true,
        sleepRecords: sleepRecords ?? true,
        currentMedicines: currentMedicines ?? true,
      },
      updatedAt: '2026-06-17T12:00:00.000Z',
      passwordReauthenticationRequired: true,
      ...rest,
    };
  }

  it('disables all tools and sets interactiveChatReady=false when assistantEnabled is false', () => {
    const policy = service.evaluate(
      buildFoundation(),
      buildSettings({ assistantEnabled: false }),
    );

    expect(policy.interactiveChatReady).toBe(false);
    expect(policy.contextPermittedToolNames).toEqual([]);
    expect(policy.executableToolNames).toEqual([]);
    expect(policy.toolCapabilities.every((tc) => !tc.enabled)).toBe(true);
    expect(
      policy.toolCapabilities.every(
        (tc) => tc.disabledReason === 'chat_disabled',
      ),
    ).toBe(true);
  });

  it('returns empty enabledContextSources when all context toggles are off', () => {
    const policy = service.evaluate(
      buildFoundation(),
      buildSettings({
        healthProfile: false,
        records: false,
        sleepRecords: false,
        currentMedicines: false,
      }),
    );

    expect(policy.enabledContextSources).toEqual([]);
    // Tools that require no context source (e.g. get_user_settings) are still permitted
    expect(policy.contextPermittedToolNames).toContain('get_user_settings');
    // Tools that require a context source are not permitted
    expect(policy.contextPermittedToolNames).not.toContain('get_today_records');
    expect(policy.contextPermittedToolNames).not.toContain('get_user_profile');
  });

  it('marks tools as not_implemented when not in implementedToolNames', () => {
    const policy = service.evaluate(
      buildFoundation({
        implementedToolNames: ['get_user_settings', 'get_user_profile'],
      }),
      buildSettings(),
    );

    const settingsCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'get_user_settings',
    );
    const recordsCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'get_today_records',
    );

    expect(settingsCap?.enabled).toBe(true);
    expect(settingsCap?.disabledReason).toBeNull();
    expect(recordsCap?.implemented).toBe(false);
    expect(recordsCap?.enabled).toBe(false);
    expect(recordsCap?.disabledReason).toBe('not_implemented');
  });

  it('marks tools as model_not_configured when chatModelConfigured is false', () => {
    const policy = service.evaluate(
      buildFoundation({ chatModelConfigured: false }),
      buildSettings(),
    );

    expect(policy.toolCapabilities.every((tc) => !tc.enabled)).toBe(true);
    // When chatModelConfigured is false but assistantEnabled and context is on,
    // disabledReason should be model_not_configured
    const settingsCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'get_user_settings',
    );
    expect(settingsCap?.disabledReason).toBe('model_not_configured');
  });

  it('marks retrieval tools as retrieval_unavailable when the sidecar is off', () => {
    const policy = service.evaluate(
      buildFoundation({ retrievalAvailable: false }),
      buildSettings(),
    );

    // Only the LightRAG-backed tool is gated: DrugBank passages read Lucent's
    // own pgvector table and must stay enabled.
    const retrievalCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'search_cn_knowledge',
    );
    expect(retrievalCap?.implemented).toBe(true);
    expect(retrievalCap?.enabled).toBe(false);
    expect(retrievalCap?.disabledReason).toBe('retrieval_unavailable');
    expect(retrievalCap?.disabledMessage).toMatch(/LightRAG/i);

    const drugbankCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'search_drugbank',
    );
    expect(drugbankCap?.enabled).toBe(true);
    expect(drugbankCap?.disabledReason).toBeNull();
    expect(drugbankCap?.disabledMessage).toBeNull();
  });

  it('marks ontology tools as ontology_unavailable when Semantica is off', () => {
    const policy = service.evaluate(
      buildFoundation({ oagAvailable: false }),
      buildSettings(),
    );
    const ontologyCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'reason_ontology',
    );
    expect(ontologyCap?.disabledReason).toBe('ontology_unavailable');
    expect(ontologyCap?.disabledMessage).toMatch(/Semantica/i);
  });

  it('marks hypergraph tools as hypergraph_unavailable when the sidecar is off', () => {
    const policy = service.evaluate(
      buildFoundation({ hypergraphAvailable: false }),
      buildSettings(),
    );
    const hyperCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'query_hypergraph',
    );
    expect(hyperCap?.disabledReason).toBe('hypergraph_unavailable');
    expect(hyperCap?.disabledMessage).toMatch(/hypergraph/i);
  });

  it('reports retrieval_unavailable ahead of model_not_configured for retrieval tools', () => {
    const policy = service.evaluate(
      buildFoundation({
        retrievalAvailable: false,
        chatModelConfigured: false,
      }),
      buildSettings(),
    );

    const retrievalCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'search_cn_knowledge',
    );
    // The sidecar gap is the more specific and actionable cause.
    expect(retrievalCap?.disabledReason).toBe('retrieval_unavailable');

    const settingsCap = policy.toolCapabilities.find(
      (tc) => tc.name === 'get_user_settings',
    );
    expect(settingsCap?.disabledReason).toBe('model_not_configured');
  });

  it('filters executableToolNames to only implemented and permitted tools', () => {
    const policy = service.evaluate(
      buildFoundation({
        implementedToolNames: [
          'get_user_settings',
          'get_today_records',
          'search_cn_products',
        ],
      }),
      buildSettings({
        records: false, // disables get_today_records
      }),
    );

    // get_today_records requires daily_records context, which is disabled
    expect(policy.executableToolNames).not.toContain('get_today_records');
    // get_user_settings and search_cn_products require no context
    expect(policy.executableToolNames).toContain('get_user_settings');
    expect(policy.executableToolNames).toContain('search_cn_products');
  });

  it('sets interactiveChatReady=false when foundation.interactiveChatReady is false', () => {
    const policy = service.evaluate(
      buildFoundation({ interactiveChatReady: false }),
      buildSettings(),
    );

    expect(policy.interactiveChatReady).toBe(false);
  });

  it('handles only sleep_records enabled', () => {
    const policy = service.evaluate(
      buildFoundation(),
      buildSettings({
        healthProfile: false,
        records: false,
        sleepRecords: true,
        currentMedicines: false,
      }),
    );

    expect(policy.enabledContextSources).toEqual(['sleep_records']);
    expect(policy.contextPermittedToolNames).toContain('get_sleep_summary');
    expect(policy.contextPermittedToolNames).not.toContain('get_user_profile');
    expect(policy.contextPermittedToolNames).not.toContain('get_medicines');
  });
});
