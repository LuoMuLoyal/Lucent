import {
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { toDomainFailure } from '../services/provider-failures.js';
import type { ConversationView } from './conversation.js';
import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AssistantCapabilitiesView } from '../ports/views.js';
import type { AssistantConversationView } from '../ports/views.js';
import type { AssistantMessageDataView } from '../ports/views.js';
import type { StreamAssistantMessagesView } from '../ports/views.js';
import type {
  AssistantConfirmResultView,
  ConfirmAssistantProposalView,
} from '../ports/views.js';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import { IUserSettingsPort } from '../../../settings/index.js';
import { AssistantPolicyService } from '../services/policy.js';
import { Conversations } from './conversation.js';
import { AssistantMemoryService } from '../services/memory.js';
import type { AssistantStreamChunkEvent } from '../ports/assistant.js';
import { AssistantProposalConfirmService } from './confirm-proposal.js';
import { AssistantStreamOrchestratorService } from './stream-message.js';
import { ConnectorService } from '../../../connectors/index.js';
import { SkillsService } from '../../../skills/index.js';
import { externalToolName } from '../../domain/mcp/external-tools.js';
import {
  ModelExecutionService,
  type EffectiveModelInfo,
} from '../../../models/index.js';

/**
 * Collapses a use-case `Outcome` (a plain promise) back into the
 * `ResultAsync` the transport expects. The use case returns a discriminated
 * value because its rules are domain vocabulary; the wire contract is a
 * `DomainFailure` (ADR-0012), and this is where the two meet.
 */
function settle(
  outcome: Promise<
    { ok: true; view: ConversationView } | { ok: false; failure: DomainFailure }
  >,
): ResultAsync<ConversationView, DomainFailure> {
  return fromPromise(outcome, (error) => toDomainFailure(error)).andThen(
    (result) => (result.ok ? okAsync(result.view) : errAsync(result.failure)),
  );
}

@Injectable()
export class AssistantService {
  constructor(
    private readonly userSettingsService: IUserSettingsPort,
    private readonly assistantPolicyService: AssistantPolicyService,
    private readonly assistantConversationService: Conversations,
    private readonly assistantMemoryService: AssistantMemoryService,
    private readonly proposalConfirmService: AssistantProposalConfirmService,
    private readonly streamOrchestratorService: AssistantStreamOrchestratorService,
    private readonly connectors: ConnectorService,
    private readonly skills: SkillsService,
    private readonly configService: ConfigService,
    @Optional()
    private readonly modelExecution?: ModelExecutionService,
  ) {}

  getFoundationCapabilities() {
    return this.streamOrchestratorService.getFoundationCapabilities();
  }

  async getCapabilities(userId: string): Promise<AssistantCapabilitiesView> {
    const rawFoundation = this.getFoundationCapabilities();
    const settings = await this.userSettingsService.getSettings(userId);
    const resolved =
      this.modelExecution == null
        ? null
        : await this.modelExecution.resolveTurnModel(userId);
    const foundation =
      resolved == null
        ? rawFoundation
        : {
            ...rawFoundation,
            chatModelConfigured: resolved.info.usable,
            interactiveChatReady: resolved.info.usable,
            modelToolUseSupported: resolved.info.capabilities.toolUse,
            modelUnavailableReason: resolved.info.unavailableReason,
          };
    const policy = this.assistantPolicyService.evaluate(foundation, settings);
    const modelView = describeEffectiveModel(
      resolved?.info ?? null,
      rawFoundation.chatModelConfigured,
    );
    const [servers, skills] = await Promise.all([
      this.connectors.listRuntime(userId),
      this.skills.listEnabled(userId),
    ]);

    const memoryAvailable = foundation.memoryAvailable;
    const memoryUnavailableReason =
      settings.assistantMemoryEnabled && !memoryAvailable
        ? 'memory_disabled'
        : null;

    return {
      phase: foundation.phase,
      assistantEnabled: settings.assistantEnabled,
      assistantMemoryEnabled: settings.assistantMemoryEnabled,
      assistantContext: settings.assistantContext,
      chatModelConfigured: foundation.chatModelConfigured,
      interactiveChatReady: policy.interactiveChatReady,
      model: modelView,
      inputModalities:
        resolved?.info.usable === true
          ? [...resolved.info.capabilities.input]
          : rawFoundation.chatModelConfigured && resolved == null
            ? ['text']
            : [],
      langGraphReady: foundation.langGraphReady,
      streamingSupported: true,
      streamingTransport: 'sse',
      markdownRenderingRecommended: true,
      ragEnabled: foundation.ragEnabled,
      memoryAvailable,
      memoryUnavailableReason,
      deploymentNotices: buildDeploymentNotices({
        retrievalAvailable: foundation.retrievalAvailable,
        oagAvailable: foundation.oagAvailable,
        hypergraphAvailable: foundation.hypergraphAvailable,
        memoryAvailable,
        chatModelConfigured: foundation.chatModelConfigured,
        assistantMemoryEnabled: settings.assistantMemoryEnabled,
        vectorProvider:
          this.configService.get<string>(EnvKey.VECTOR_PROVIDER) ?? 'pgvector',
      }),

      tools: policy.toolCapabilities,
      externalServers: servers.map((server) => ({
        slug: server.slug,
        displayName: server.displayName,
        status: server.status,
        tools: server.tools.map((tool) => ({
          name: externalToolName(server.slug, tool.name),
          enabled: true,
        })),
      })),
      skills: skills.map((skill) => ({
        slug: skill.slug,
        name: skill.name,
        description: skill.description,
        enabled: skill.enabled,
      })),
      updatedAt: settings.updatedAt,
    };
  }

  async getLatestConversation(
    userId: string,
  ): Promise<AssistantConversationView | null> {
    const conversation = await this.assistantConversationService.latest(userId);
    return conversation == null ? null : conversation;
  }

  async listRecentConversations(userId: string) {
    return this.assistantConversationService.listRecent(userId);
  }

  openConversation(
    userId: string,
    conversationId: string,
  ): ResultAsync<AssistantConversationView, DomainFailure> {
    return settle(
      this.assistantConversationService.open(userId, conversationId),
    );
  }

  async clearLatestConversation(userId: string): Promise<{
    cleared: boolean;
    archivedConversationId: string | null;
  }> {
    const archived =
      await this.assistantConversationService.archiveLatest(userId);
    return {
      cleared: archived.archivedConversationId != null,
      archivedConversationId: archived.archivedConversationId,
    };
  }

  renameConversation(
    userId: string,
    conversationId: string,
    title: string | null,
  ): ResultAsync<AssistantConversationView, DomainFailure> {
    // A rename always carries a title; the DTO allows null because the
    // synchronous truncation can be absent for a turn with no user message.
    return settle(
      this.assistantConversationService.rename(
        userId,
        conversationId,
        title ?? '',
      ),
    );
  }

  deleteConversation(
    userId: string,
    conversationId: string,
  ): ResultAsync<AssistantConversationView, DomainFailure> {
    return settle(
      this.assistantConversationService.remove(userId, conversationId),
    );
  }

  /**
   * Erases all persisted cross-conversation memories for the user (F-9
   * memory-erase entry point, used by the settings page). Memory is stored as
   * user-level Mem0 facts, not per-conversation rows, so deleting one
   * conversation intentionally leaves cross-conversation memory untouched.
   */
  async clearAssistantMemory(userId: string): Promise<{ cleared: number }> {
    return this.assistantMemoryService.deleteAllForUser(userId);
  }

  confirmProposal(
    userId: string,
    conversationId: string,
    dto: ConfirmAssistantProposalView,
  ): ResultAsync<AssistantConfirmResultView, DomainFailure> {
    return this.proposalConfirmService.confirmProposal(
      userId,
      conversationId,
      dto,
      (uid, cid) => this.assistantConversationService.find(uid, cid),
    );
  }

  streamMessages(
    userId: string,
    dto: StreamAssistantMessagesView,
    language: string,
    onChunk: (event: AssistantStreamChunkEvent) => void | Promise<void>,
  ): ResultAsync<AssistantMessageDataView, DomainFailure> {
    return this.streamOrchestratorService.streamMessages(
      userId,
      dto,
      language,
      onChunk,
    );
  }

  regenerateConversation(
    userId: string,
    conversationId: string,
    onChunk: (event: AssistantStreamChunkEvent) => void | Promise<void>,
  ): ResultAsync<AssistantMessageDataView, DomainFailure> {
    return this.streamOrchestratorService.regenerateConversation(
      userId,
      conversationId,
      onChunk,
      (uid, cid) => this.assistantConversationService.find(uid, cid),
    );
  }
}

function buildDeploymentNotices(input: {
  retrievalAvailable: boolean;
  oagAvailable: boolean;
  hypergraphAvailable: boolean;
  memoryAvailable: boolean;
  chatModelConfigured: boolean;
  assistantMemoryEnabled: boolean;
  vectorProvider: string;
}): AssistantCapabilitiesView['deploymentNotices'] {
  const notices: AssistantCapabilitiesView['deploymentNotices'] = [];
  if (!input.retrievalAvailable) {
    notices.push({
      code: 'retrieval_disabled',
      message:
        'Medicine knowledge search (LightRAG) is not enabled on this deployment.',
    });
  }
  if (!input.oagAvailable) {
    notices.push({
      code: 'ontology_disabled',
      message:
        'Ontology reasoning (Semantica) is not enabled on this deployment.',
    });
  }
  if (!input.hypergraphAvailable) {
    notices.push({
      code: 'hypergraph_disabled',
      message:
        'Knowledge hypergraph queries are not enabled on this deployment.',
    });
  }
  if (input.assistantMemoryEnabled && !input.memoryAvailable) {
    notices.push({
      code: 'memory_disabled',
      message:
        'Long-term assistant memory is on in settings, but the memory sidecar is not enabled on this deployment.',
    });
  }
  if (!input.chatModelConfigured) {
    notices.push({
      code: 'operator_ai_unconfigured',
      message: 'No usable chat model is configured for this account.',
    });
  }
  if (input.vectorProvider.trim() === 'none') {
    notices.push({
      code: 'vector_disabled',
      message:
        'Semantic medicine passage search is disabled on this deployment.',
    });
  }
  return notices;
}

function describeEffectiveModel(
  info: EffectiveModelInfo | null,
  legacyOperatorConfigured: boolean,
): AssistantCapabilitiesView['model'] {
  if (info == null) {
    return legacyOperatorConfigured
      ? {
          source: 'operator',
          providerName: null,
          modelId: null,
          modelName: null,
          reasoningEffort: null,
          availableEfforts: [],
          defaultEffort: null,
          capabilities: {
            input: ['text'],
            toolUse: true,
            structuredOutput: 'tools',
          },
          configVersion: null,
          usable: true,
          unavailableReason: null,
        }
      : null;
  }
  if (
    info.source === 'operator' &&
    info.unavailableReason === 'not_configured'
  ) {
    return null;
  }
  return {
    source: info.source,
    providerName: info.providerName,
    modelId: info.modelId,
    modelName: info.modelName,
    reasoningEffort: info.reasoningEffort,
    availableEfforts: [...info.availableEfforts],
    defaultEffort: info.defaultEffort,
    capabilities: {
      input: [...info.capabilities.input],
      toolUse: info.capabilities.toolUse,
      structuredOutput: info.capabilities.structuredOutput,
    },
    configVersion: info.configVersion,
    usable: info.usable,
    unavailableReason: info.unavailableReason,
  };
}
