import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DailyRecordCandidatesService } from '../record/index.js';
import { RecordsService } from '../record/index.js';
import { RecordModule } from '../record/record.module.js';
import { LlmCommonModule } from '../../common/index.js';
import { LlmRuntimeModule } from '../../llm-runtime/llm-runtime.module.js';
import { ReminderModule } from '../reminder/reminder.module.js';
import { RemindersService } from '../reminder/index.js';
import { MedicinesModule } from '../medicines/medicines.module.js';
import { ContextModule } from '../context/context.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AssistantRuntimeService } from './adapters/agent/runtime.js';
import { AssistantStreamService } from './application/services/stream.js';
import { AssistantCheckpointerService } from './infrastructure/agent/checkpointer.js';
import { Conversations } from './application/use_cases/conversation.js';
import { AssistantMemoryService } from './application/services/memory.js';
import { AssistantController } from './adapters/http/assistant.controller.js';
import { AssistantPolicyService } from './application/services/policy.js';
import { HistoricalAiSummaryService } from './application/use_cases/summaries.js';
import { AssistantService } from './application/use_cases/assistant.js';
import { AssistantProposalConfirmService } from './application/use_cases/confirm-proposal.js';
import { AssistantStreamOrchestratorService } from './application/use_cases/stream-message.js';
import {
  DAILY_RECORD_CANDIDATE_GENERATOR,
  DAILY_RECORD_READER,
  MEDICINE_REMINDER_READER,
} from './application/ports/readers.js';
import { ASSISTANT_CONVERSATIONS } from './domain/conversation/conversations.js';

import { ASSISTANT_SUMMARIES } from './domain/summary/summaries.js';
import {
  ASSISTANT_AGENT_RUNTIME,
  ASSISTANT_CHECKPOINTER,
  ASSISTANT_TOOL_EXECUTOR,
} from './application/ports/agent-runtime.js';
import { PrismaConversations } from './infrastructure/persistence/conversations.js';
import { Mem0ClientService } from './infrastructure/memory/mem0-client.js';
import { ASSISTANT_MEMORY_SIDECAR } from './application/ports/memory.js';
import { ConnectorsModule } from '../connectors/connectors.module.js';
import { SkillsModule } from '../skills/skills.module.js';
import { ModelsModule } from '../models/models.module.js';
import { FilesModule } from '../files/files.module.js';
import { RunnerModule } from '../runner/runner.module.js';
import { PluginsModule } from '../plugins/plugins.module.js';
import { McpConnectorRegistry } from './infrastructure/mcp/registry.js';
import { RunnerMcpBridge } from './infrastructure/mcp/runner-bridge.js';
import { CompositeExternalMcp } from './infrastructure/mcp/composite-registry.js';
import { ASSISTANT_EXTERNAL_MCP } from './application/ports/external-mcp.js';
import { PrismaSummaries } from './infrastructure/persistence/summaries.js';
import { AssistantContextService } from './application/services/tool-context.js';
import { ConversationThreadLock } from './application/services/conversation-thread-lock.js';

import { AssistantToolDrugbankEntityResolveService } from './adapters/acl/tools/drugbank/entity-resolve.service.js';

import { AssistantToolDrugbankSearchService } from './adapters/acl/tools/drugbank/search.service.js';

import {
  ASSISTANT_LIGHTRAG,
  ASSISTANT_SEMANTICA,
} from './application/ports/retrieval.js';
import { ASSISTANT_HYPERGRAPH } from './application/ports/hypergraph.js';
import { HypergraphClient } from './infrastructure/retrieval/hypergraph-client.js';
import { AssistantToolHypergraphQueryService } from './adapters/acl/tools/hypergraph/hypergraph-query.service.js';
import { LightragClientService } from './infrastructure/retrieval/lightrag-client.js';

import { AssistantToolKnowledgeRetrievalService } from './adapters/acl/tools/retrieval/knowledge.service.js';

import { SemanticaClientService } from './infrastructure/retrieval/semantica-client.js';

import { OntologyCypherGeneratorService } from './adapters/acl/tools/ontology/cypher-generator.service.js';

import { AssistantToolOntologyReasoningService } from './adapters/acl/tools/ontology/ontology-reasoning.service.js';

import { AssistantToolRuleReasoningService } from './adapters/acl/tools/ontology/rule-reasoning.service.js';

import { AssistantToolMedicineLookupService } from './adapters/acl/tools/medicine/lookup.service.js';
import { AssistantDrugbankLookupService } from './adapters/acl/tools/medicine/drugbank-lookup.service.js';
import { AssistantToolOnsidesService } from './adapters/acl/tools/medicine/onsides.service.js';
import { AssistantToolFoodDrugService } from './adapters/acl/tools/medicine/food-drug.service.js';

import { AssistantToolProposalService } from './adapters/acl/tools/proposal/proposal.service.js';
import { AssistantDailyRecordProposalService } from './adapters/acl/tools/proposal/daily-record-proposal.service.js';
import { AssistantSettingsProposalService } from './adapters/acl/tools/proposal/settings-proposal.service.js';

import { AssistantToolReadService } from './adapters/acl/tools/read/read.service.js';

import { AssistantToolRecordQueryService } from './adapters/acl/tools/records/query.service.js';

import { AssistantToolService } from './adapters/acl/tool-executor.js';

import { VectorStoreFactory } from './adapters/acl/tools/vector/vector-store.factory.js';

@Module({
  imports: [
    AuthModule,
    ConnectorsModule,
    SkillsModule,
    RunnerModule,
    ModelsModule,
    FilesModule,
    LlmCommonModule,
    LlmRuntimeModule,
    MedicinesModule,
    SettingsModule,
    ContextModule,
    RecordModule,
    ReminderModule,
    PluginsModule,
  ],
  controllers: [AssistantController],
  providers: [
    AssistantRuntimeService,
    { provide: ASSISTANT_AGENT_RUNTIME, useExisting: AssistantRuntimeService },
    AssistantStreamService,
    AssistantCheckpointerService,
    VectorStoreFactory,
    PrismaConversations,
    { provide: ASSISTANT_CONVERSATIONS, useExisting: PrismaConversations },
    Mem0ClientService,
    { provide: ASSISTANT_MEMORY_SIDECAR, useExisting: Mem0ClientService },
    McpConnectorRegistry,
    RunnerMcpBridge,
    CompositeExternalMcp,
    { provide: ASSISTANT_EXTERNAL_MCP, useExisting: CompositeExternalMcp },
    PrismaSummaries,
    { provide: ASSISTANT_SUMMARIES, useExisting: PrismaSummaries },
    Conversations,
    AssistantMemoryService,
    AssistantPolicyService,
    ConversationThreadLock,
    HistoricalAiSummaryService,
    AssistantContextService,
    AssistantToolRecordQueryService,
    AssistantToolProposalService,
    AssistantDailyRecordProposalService,
    AssistantSettingsProposalService,
    AssistantToolService,
    { provide: ASSISTANT_TOOL_EXECUTOR, useExisting: AssistantToolService },
    {
      provide: ASSISTANT_CHECKPOINTER,
      useExisting: AssistantCheckpointerService,
    },
    AssistantToolReadService,
    LightragClientService,
    // The tool adapters inject these ports by string token (see
    // `application/ports/retrieval.ts`), so the aliases must exist here.
    { provide: ASSISTANT_LIGHTRAG, useExisting: LightragClientService },
    AssistantToolKnowledgeRetrievalService,
    SemanticaClientService,
    { provide: ASSISTANT_SEMANTICA, useExisting: SemanticaClientService },
    OntologyCypherGeneratorService,
    AssistantToolOntologyReasoningService,
    AssistantToolRuleReasoningService,
    HypergraphClient,
    { provide: ASSISTANT_HYPERGRAPH, useExisting: HypergraphClient },
    AssistantToolHypergraphQueryService,
    AssistantToolMedicineLookupService,
    AssistantDrugbankLookupService,
    AssistantToolOnsidesService,
    AssistantToolFoodDrugService,
    AssistantToolDrugbankEntityResolveService,
    AssistantToolDrugbankSearchService,
    AssistantProposalConfirmService,
    AssistantStreamOrchestratorService,
    AssistantService,
    {
      provide: MEDICINE_REMINDER_READER,
      useExisting: RemindersService,
    },
    {
      provide: DAILY_RECORD_READER,
      useExisting: RecordsService,
    },
    {
      provide: DAILY_RECORD_CANDIDATE_GENERATOR,
      useExisting: DailyRecordCandidatesService,
    },
  ],
  // `AssistantToolService` 的导出是给 `McpModule` 的：MCP 执行适配器把调用转发给
  // 既有 `executeMany`，而那是它唯一的依赖（见 `mcp` 模块的 `adapters/execution.ts`）。
  // `ASSISTANT_EXTERNAL_MCP` / `CompositeExternalMcp` 供 tickets 等共用 runner+connectors 工具源。
  exports: [
    HistoricalAiSummaryService,
    AssistantService,
    AssistantToolService,
    CompositeExternalMcp,
    ASSISTANT_EXTERNAL_MCP,
  ],
})
export class AssistantModule {}
