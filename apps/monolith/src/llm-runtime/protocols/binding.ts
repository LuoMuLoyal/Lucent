import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type {
  ModelAuthMethod,
  ModelCapabilities,
  ModelProtocol,
  ThinkingConfig,
  ThinkingEffort,
} from '../../modules/models/domain/shared/model-values.js';

/**
 * Provenance recorded on generated assistant messages. Not secret, never
 * includes URLs, headers, or credentials.
 */
export interface GeneratedBy {
  readonly providerName: string;
  readonly modelId: string;
  readonly modelName: string;
  readonly reasoningEffort: ThinkingEffort | null;
}

/**
 * Fully resolved, immutable model target for one request / turn.
 *
 * Everything needed to construct a protocol client is captured here: protocol,
 * endpoint, credentials, model id, capabilities, effective reasoning effort and
 * the profile/model/connection versions. Operators and user-configured models
 * share it, so downstream code never branches on where the model came from.
 */
export interface ModelExecutionBinding {
  readonly source: 'operator' | 'user';
  readonly bindingKey: string;
  readonly providerId: string | null;
  readonly connectionId: string | null;
  readonly connectionVersion: number | null;
  readonly authMethod: ModelAuthMethod | 'operator';
  readonly configVersion: string;
  readonly providerName: string;
  readonly protocol: ModelProtocol;
  readonly baseUrl: string | null;
  readonly apiKey: string | null;
  readonly headers: Readonly<Record<string, string>>;
  readonly wireModelId: string;
  readonly modelName: string;
  readonly capabilities: ModelCapabilities;
  readonly thinking: ThinkingConfig;
  readonly reasoningEffort: ThinkingEffort | null;
  readonly contextWindow: number | null;
  readonly maxOutputTokens: number | null;
  readonly compat: Readonly<Record<string, unknown>> | null;
  readonly timeoutMs: number;
  readonly temperature: number;
}

export interface ModelExecutionUnavailable {
  readonly source: 'operator' | 'user';
  readonly reason:
    | 'not_configured'
    | 'model_missing'
    | 'model_not_owned'
    | 'connection_missing'
    | 'connection_disconnected'
    | 'credential_missing'
    | 'credential_invalid'
    | 'auth_unavailable'
    | 'reasoning_unsupported'
    | 'endpoint_blocked';
  readonly providerName: string | null;
  readonly modelId: string | null;
  readonly modelName: string | null;
}

export type ModelExecutionResolution =
  | { readonly ok: true; readonly binding: ModelExecutionBinding }
  | { readonly ok: false; readonly unavailable: ModelExecutionUnavailable };

export interface ModelBindingFactory {
  createChatModel(binding: ModelExecutionBinding): BaseChatModel;
}

export function bindingToGeneratedBy(
  binding: ModelExecutionBinding,
): GeneratedBy {
  return {
    providerName: binding.providerName,
    modelId: binding.wireModelId,
    modelName: binding.modelName,
    reasoningEffort: binding.reasoningEffort,
  };
}
