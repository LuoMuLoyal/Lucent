/**
 * What the graph nodes need from the outside world (ADR-0024 `adapters/agent`).
 *
 * This contract lives in its own file on purpose: `graph.ts` assembles the
 * graph and the nodes under it are passed the same object, so declaring it in
 * `graph.ts` made graph -> node -> graph a cycle. A types-only module breaks
 * that cycle without changing a single behaviour — the dependency direction is
 * now graph -> nodes -> deps, one-way.
 *
 * Type-only on purpose: nothing here may import a runtime value, or the cycle
 * comes back through the emitted `import` statements.
 */
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { ToolName } from '../../domain/policies/tool-permission.js';
import type {
  AssistantToolCall,
  AssistantToolExecutionResult,
} from '../../application/ports/assistant.js';
import type { ToolLimitBudgets } from '../acl/tools/shared/tool-definitions.js';
import type { AssistantRespondCache } from './respond.js';

/** Callback type for executing tools inside the graph. */
export type ToolExecutorFn = (
  toolCalls: readonly AssistantToolCall[],
) => Promise<AssistantToolExecutionResult[]>;

/** Callback type for creating the LLM model. */
export type ModelFactoryFn = () => BaseChatModel;

/**
 * Callback type for building the system prompt.
 *
 * One prompt for the whole turn: the tool list is the only thing that varies,
 * and it is the permission-filtered candidate set the caller already computed.
 */
export type SystemPromptFn = (tools: readonly ToolName[]) => string;

export type AssistantTextCallback = (text: string) => void | Promise<void>;

export interface AssistantGraphDeps {
  createModel: ModelFactoryFn;
  onText?: AssistantTextCallback;
  executeTools: ToolExecutorFn;
  buildSystemPrompt: SystemPromptFn;
  /** Advertised tool limits for this build (read per turn). */
  toolBudgets?: () => ToolLimitBudgets;
  /** Per-node run timeout; the resolver exists because it tracks tunable budgets. */
  nodeTimeoutMs?: () => number;
  /**
   * Tool-loop cap for this build, read once per graph construction.
   *
   * Exposed as a resolver because it is a runtime-tunable budget: lowering it
   * must not require a code change, and the cap is visible to the caller as
   * `stopReason: 'tool_cap_reached'` rather than being a silent truncation.
   */
  maxToolLoops?: () => number;
  /** Builds the persisted cross-conversation memory block for a user. */
  buildMemoryBlock?: (userId: string) => Promise<string>;
  /** Simple-chat response cache; when absent, replies are not cached. */
  respondCache?: AssistantRespondCache;
  /** Additional cache-key scope for user-configured models (user + binding). */
  respondCacheKeyPrefix?: string;
  /** Postgres-backed checkpointer; when null the graph stays stateless. */
  checkpointer?: BaseCheckpointSaver | null;
  /** Persisted conversation id, used as the LangGraph thread id. */
  conversationId?: string;
  /**
   * Remote MCP tools to advertise alongside the built-in ones.
   *
   * A resolver, not a value: the list is fetched from the remote server and
   * cached per process, and the graph is built per turn. Returning `[]` (the
   * disabled / unreachable case) binds nothing extra, which is the same shape
   * as "no remote server configured".
   */
  listExternalServers?: () => Promise<
    readonly {
      readonly slug: string;
      readonly tools: readonly {
        readonly name: string;
        readonly description: string;
        readonly inputSchema: Record<string, unknown>;
      }[];
    }[]
  >;
  /**
   * Tools that are not built-ins and not remote MCP tools: `list_connectors`,
   * `list_skills`, and `load_skill`. Absent means the turn has none of them.
   */
  metaTools?: readonly {
    readonly name: string;
    readonly description: string;
    readonly inputSchema: Record<string, unknown>;
  }[];
  /**
   * The on-demand catalog for this turn's prompt.
   *
   * A value, not a resolver: it is fetched once per turn and handed to both the
   * prompt and (indirectly) the loader's validation, so the two cannot
   * describe different generations.
   */
  externalToolCatalog?: string;
  /**
   * Re-resolves the bindable tool set before **every** model step.
   *
   * This is the Lucent equivalent of DSH's `when` activation condition: DSH
   * evaluates each registration's `when({ agent })` inside `tools.resolve()`,
   * once per step, so a capability that disappears mid-turn (a sidecar going
   * away, an operator flipping a runtime key) stops being offered immediately.
   *
   * Absent means "use `state.allowedTools` as-is" — the turn-level snapshot the
   * caller computed. Present, the returned set replaces it for this step only;
   * the graph's own channel is left alone so a resumed thread keeps what it
   * started with.
   *
   * It may be async because the real resolver has to read settings, and a
   * `ToolName[]` is what `buildToolDefinitions` wants.
   */
  resolveAllowedTools?: (
    current: readonly ToolName[],
    loadedSkillSlugs: readonly string[],
  ) => Promise<readonly ToolName[]>;
}
