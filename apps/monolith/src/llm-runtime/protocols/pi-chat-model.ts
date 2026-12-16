import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import {
  AIMessage,
  AIMessageChunk,
  type BaseMessage,
} from '@langchain/core/messages';
import { convertToOpenAITool } from '@langchain/core/utils/function_calling';
import { normalizeContext } from '@earendil-works/pi-ai';
import type {
  AssistantMessage,
  Context,
  JsonObject,
  Message as PiMessage,
  Model as PiModel,
  SimpleStreamOptions,
  ThinkingLevel,
  Tool as PiTool,
  ToolCall as PiToolCall,
  Usage,
} from '@earendil-works/pi-ai';
import { streamSimple as openAiCompletionsSimple } from '@earendil-works/pi-ai/api/openai-completions';
import { streamSimple as openAiResponsesSimple } from '@earendil-works/pi-ai/api/openai-responses';
import { streamSimple as openAiCodexSimple } from '@earendil-works/pi-ai/api/openai-codex-responses';
import { streamSimple as azureResponsesSimple } from '@earendil-works/pi-ai/api/azure-openai-responses';
import { streamSimple as anthropicSimple } from '@earendil-works/pi-ai/api/anthropic-messages';
import { streamSimple as googleSimple } from '@earendil-works/pi-ai/api/google-generative-ai';
import { streamSimple as googleInteractionsSimple } from '@earendil-works/pi-ai/api/google-interactions';
import { streamSimple as googleVertexSimple } from '@earendil-works/pi-ai/api/google-vertex';
import { streamSimple as bedrockSimple } from '@earendil-works/pi-ai/api/bedrock-converse-stream';
import { streamSimple as mistralSimple } from '@earendil-works/pi-ai/api/mistral-conversations';
import { streamSimple as piMessagesSimple } from '@earendil-works/pi-ai/api/pi-messages';
import type { BindToolsInput } from '@langchain/core/language_models/chat_models';
import type { ModelExecutionBinding } from './binding.js';
import type { ModelProtocol } from '../../modules/models/domain/shared/model-values.js';

type StreamSimpleFn = (
  model: PiModel<string>,
  context: ReturnType<typeof normalizeContext>,
  options?: SimpleStreamOptions,
) => ReturnType<typeof openAiCompletionsSimple>;

const PROTOCOL_IMPLEMENTATIONS: Readonly<
  Record<ModelProtocol, StreamSimpleFn>
> = {
  'openai-completions': openAiCompletionsSimple,
  'openai-responses': openAiResponsesSimple,
  'openai-codex-responses': openAiCodexSimple,
  'azure-openai-responses': azureResponsesSimple,
  'anthropic-messages': anthropicSimple,
  'google-generative-ai': googleSimple,
  'google-interactions': googleInteractionsSimple,
  'google-vertex': googleVertexSimple,
  'bedrock-converse-stream': bedrockSimple,
  'mistral-conversations': mistralSimple,
  'pi-messages': piMessagesSimple,
} as unknown as Readonly<Record<ModelProtocol, StreamSimpleFn>>;

const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

const ZERO_COST = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  total: 0,
};

export function bindingToPiModel(
  binding: ModelExecutionBinding,
): PiModel<string> {
  const thinkingMap: Record<string, string | null> = {};
  for (const level of binding.thinking.levels) {
    thinkingMap[level.effort] = level.wire ?? level.effort;
  }
  if (binding.thinking.supported && thinkingMap['off'] === undefined) {
    thinkingMap['off'] = null;
  }
  const model: Record<string, unknown> = {
    id: binding.wireModelId,
    name: binding.modelName,
    api: binding.protocol,
    provider: binding.providerId ?? 'deployment',
    baseUrl: binding.baseUrl ?? '',
    reasoning: binding.thinking.supported,
    input: [...binding.capabilities.input],
    cost: ZERO_COST,
    contextWindow: binding.contextWindow ?? 0,
    maxTokens: binding.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    ...(binding.thinking.supported ? { thinkingLevelMap: thinkingMap } : {}),
    ...(binding.compat != null ? { compat: binding.compat } : {}),
  };
  return model as unknown as PiModel<string>;
}

function emptyUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { ...ZERO_COST },
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function messageText(content: BaseMessage['content']): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const part of content) {
    if (typeof part === 'string') {
      parts.push(part);
      continue;
    }
    const record = asRecord(part);
    if (typeof record['text'] === 'string') {
      parts.push(record['text']);
    }
  }
  return parts.join('');
}

function userContent(
  content: BaseMessage['content'],
  allowImages: boolean,
):
  | string
  | Array<
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mimeType: string }
    > {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string }
  > = [];
  for (const part of content) {
    if (typeof part === 'string') {
      parts.push({ type: 'text', text: part });
      continue;
    }
    const record = asRecord(part);
    if (typeof record['text'] === 'string') {
      parts.push({ type: 'text', text: record['text'] });
      continue;
    }
    const rawImage = record['image_url'];
    const imageRecord = asRecord(rawImage);
    const imageUrl =
      typeof rawImage === 'string'
        ? rawImage
        : typeof imageRecord['url'] === 'string'
          ? imageRecord['url']
          : null;
    if (imageUrl != null) {
      if (!allowImages) {
        parts.push({
          type: 'text',
          text: '[image omitted: current model does not accept image input]',
        });
        continue;
      }
      const match = /^data:([^;,]+);base64,(.+)$/u.exec(imageUrl);
      if (match != null) {
        parts.push({
          type: 'image',
          mimeType: match[1] ?? 'application/octet-stream',
          data: match[2] ?? '',
        });
      }
    }
  }
  return parts.length === 0 ? '' : parts;
}

export function langChainMessagesToPi(
  messages: readonly BaseMessage[],
  allowImages = true,
): Context['messages'] {
  const out: PiMessage[] = [];
  const timestamp = Date.now();
  for (const message of messages) {
    const type = message.type;
    if (type === 'system') {
      continue;
    }
    if (type === 'human') {
      out.push({
        role: 'user',
        content: userContent(message.content, allowImages),
        timestamp,
      });
      continue;
    }
    if (type === 'tool') {
      const toolMessage = message as unknown as {
        tool_call_id?: string;
        name?: string;
        status?: string;
      };
      out.push({
        role: 'toolResult',
        toolCallId: toolMessage.tool_call_id ?? '',
        toolName: toolMessage.name ?? 'tool',
        content: [{ type: 'text', text: messageText(message.content) }],
        isError: toolMessage.status === 'error',
        timestamp,
      });
      continue;
    }
    if (type === 'ai') {
      const aiMessage = message as AIMessage;
      const blocks: AssistContent[] = [];
      const text = messageText(message.content);
      if (text.length > 0) blocks.push({ type: 'text', text });
      for (const call of aiMessage.tool_calls ?? []) {
        blocks.push({
          type: 'toolCall',
          id: call.id ?? '',
          name: call.name,
          arguments: call.args as JsonObject,
        });
      }
      out.push({
        role: 'assistant',
        content: blocks,
        api: 'openai-completions',
        provider: 'lc-history',
        model: 'history',
        usage: emptyUsage(),
        stopReason:
          (aiMessage.tool_calls?.length ?? 0) > 0 ? 'toolUse' : 'stop',
        timestamp,
      });
      continue;
    }
    out.push({
      role: 'user',
      content: messageText(message.content),
      timestamp,
    });
  }
  return out;
}

type AssistContent =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | {
      type: 'toolCall';
      id: string;
      name: string;
      arguments: JsonObject;
    };

export function langChainToolsToPi(
  tools: readonly BindToolsInput[] | undefined,
): PiTool[] | undefined {
  if (tools == null || tools.length === 0) return undefined;
  const out: PiTool[] = [];
  for (const raw of tools) {
    try {
      const converted = convertToOpenAITool(raw);
      out.push({
        name: converted.function.name,
        description: converted.function.description ?? '',
        parameters: converted.function.parameters,
      });
    } catch (error) {
      // Skip malformed tool declarations rather than failing the whole turn.
      console.warn(
        `Skipping malformed tool declaration: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  return out.length === 0 ? undefined : out;
}

function buildContext(
  messages: readonly BaseMessage[],
  tools: readonly BindToolsInput[] | undefined,
  allowImages: boolean,
): {
  context: ReturnType<typeof normalizeContext>;
} {
  const systemParts: string[] = [];
  const nonSystem: BaseMessage[] = [];
  for (const message of messages) {
    if (message.type === 'system') {
      systemParts.push(messageText(message.content));
    } else {
      nonSystem.push(message);
    }
  }
  const piMessages = langChainMessagesToPi(nonSystem, allowImages);
  const piTools = langChainToolsToPi(tools);
  const raw: Context = {
    ...(systemParts.length > 0
      ? { systemPrompt: systemParts.join('\n\n') }
      : {}),
    messages: piMessages,
    ...(piTools != null ? { tools: piTools } : {}),
  };
  return { context: normalizeContext(raw) };
}

function mapReasoning(
  binding: ModelExecutionBinding,
): ThinkingLevel | undefined {
  const effort = binding.reasoningEffort;
  if (effort == null || effort === 'off') return undefined;
  if (!binding.thinking.supported) return undefined;
  return effort;
}

export interface PiChatModelFields {
  readonly binding: ModelExecutionBinding;
  readonly tools?: readonly BindToolsInput[];
  readonly guardedFetch?: typeof globalThis.fetch;
}

export class PiAiChatModel extends BaseChatModel {
  readonly binding: ModelExecutionBinding;
  readonly tools: readonly BindToolsInput[] | undefined;
  private readonly guardedFetch: typeof globalThis.fetch | undefined;

  constructor(fields: PiChatModelFields) {
    super({});
    this.binding = fields.binding;
    this.tools = fields.tools;
    this.guardedFetch = fields.guardedFetch;
  }

  _llmType(): string {
    return 'pi-ai';
  }

  override bindTools(
    tools: BindToolsInput[],
    _kwargs?: Record<string, unknown>,
  ): this {
    return new PiAiChatModel({
      binding: this.binding,
      tools,
      ...(this.guardedFetch != null ? { guardedFetch: this.guardedFetch } : {}),
    }) as this;
  }

  private startStream(
    messages: readonly BaseMessage[],
    options: { signal?: AbortSignal; temperature?: number } | undefined,
  ): ReturnType<typeof openAiCompletionsSimple> {
    const { context } = buildContext(
      messages,
      this.tools,
      this.binding.capabilities.input.includes('image'),
    );
    const binding = this.binding;
    const impl = PROTOCOL_IMPLEMENTATIONS[binding.protocol];
    const model = bindingToPiModel(binding);
    const apiKey =
      binding.apiKey ??
      (binding.authMethod === 'none' ? 'not-required' : undefined);
    const reasoning = mapReasoning(binding);
    const streamOptions: SimpleStreamOptions = {
      ...(apiKey != null ? { apiKey } : {}),
      ...(Object.keys(binding.headers).length > 0
        ? { headers: { ...binding.headers } }
        : {}),
      ...(options?.signal != null ? { signal: options.signal } : {}),
      timeoutMs: binding.timeoutMs,
      maxRetries: 0,
      temperature: options?.temperature ?? binding.temperature,
      ...(binding.maxOutputTokens != null
        ? { maxTokens: binding.maxOutputTokens }
        : {}),
      ...(reasoning != null ? { reasoning } : {}),
      ...(this.guardedFetch != null ? { fetch: this.guardedFetch } : {}),
      ...(binding.protocol === 'azure-openai-responses' &&
      binding.baseUrl != null
        ? { azureBaseUrl: binding.baseUrl }
        : {}),
    };
    return impl(model, context, streamOptions);
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    options: Record<string, unknown>,
    _runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    const signal =
      options['signal'] instanceof AbortSignal ? options['signal'] : undefined;
    const temperature =
      typeof options['temperature'] === 'number'
        ? options['temperature']
        : undefined;
    let piStream: ReturnType<typeof openAiCompletionsSimple>;
    try {
      piStream = this.startStream(messages, {
        ...(signal != null ? { signal } : {}),
        ...(temperature != null ? { temperature } : {}),
      });
    } catch (error) {
      throw normalizePiError(error, this.binding.source);
    }
    for await (const event of piStream) {
      if (event.type === 'text_delta') {
        yield new ChatGenerationChunk({
          text: event.delta,
          message: new AIMessageChunk({ content: event.delta }),
        });
      } else if (event.type === 'thinking_delta') {
        yield new ChatGenerationChunk({
          text: '',
          message: new AIMessageChunk({
            content: '',
            additional_kwargs: { reasoning_content: event.delta },
          }),
        });
      } else if (event.type === 'toolcall_end') {
        const toolCall = event.toolCall;
        yield new ChatGenerationChunk({
          text: '',
          message: new AIMessageChunk({
            content: '',
            tool_call_chunks: [
              {
                type: 'tool_call_chunk',
                id: toolCall.id,
                name: toolCall.name,
                args: JSON.stringify(toolCall.arguments),
                index: event.contentIndex,
              },
            ],
          }),
        });
      } else if (event.type === 'error') {
        throw new PiUpstreamError(
          event.error.errorMessage ?? 'Model request failed',
          this.binding.source,
        );
      } else if (event.type === 'done') {
        const usage = event.message.usage;
        if (usage.input > 0 || usage.output > 0) {
          yield new ChatGenerationChunk({
            text: '',
            message: new AIMessageChunk({
              content: '',
              usage_metadata: {
                input_tokens: usage.input,
                output_tokens: usage.output,
                total_tokens: usage.totalTokens || usage.input + usage.output,
              },
              response_metadata: {
                finish_reason: event.reason,
                model_name: event.message.responseModel ?? event.message.model,
                system_fingerprint: 'pi-ai',
              },
            } as never),
          });
        }
      }
    }
  }

  override async _generate(
    messages: BaseMessage[],
    options: Record<string, unknown>,
    _runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> {
    const signal =
      options['signal'] instanceof AbortSignal ? options['signal'] : undefined;
    const temperature =
      typeof options['temperature'] === 'number'
        ? options['temperature']
        : undefined;
    let piStream: ReturnType<typeof openAiCompletionsSimple>;
    try {
      piStream = this.startStream(messages, {
        ...(signal != null ? { signal } : {}),
        ...(temperature != null ? { temperature } : {}),
      });
    } catch (error) {
      throw normalizePiError(error, this.binding.source);
    }
    let final: AssistantMessage;
    try {
      final = await piStream.result();
    } catch (error) {
      throw normalizePiError(error, this.binding.source);
    }
    if (final.stopReason === 'error' || final.stopReason === 'aborted') {
      throw new PiUpstreamError(
        final.errorMessage ?? 'Model request failed',
        this.binding.source,
      );
    }
    const text = final.content
      .filter(
        (block): block is { type: 'text'; text: string } =>
          block.type === 'text',
      )
      .map((block) => block.text)
      .join('');
    const toolCalls = final.content
      .filter((block): block is PiToolCall => block.type === 'toolCall')
      .map((call) => ({
        id: call.id,
        name: call.name,
        args: call.arguments,
        type: 'tool_call' as const,
      }));
    const message = new AIMessage({
      content: text,
      tool_calls: toolCalls,
      usage_metadata: {
        input_tokens: final.usage.input,
        output_tokens: final.usage.output,
        total_tokens: final.usage.totalTokens,
      },
      response_metadata: {
        finish_reason: final.stopReason,
        model_name: final.responseModel ?? final.model,
        system_fingerprint: 'pi-ai',
      },
    } as never);
    return {
      generations: [
        { text, message, generationInfo: { finish_reason: final.stopReason } },
      ],
    };
  }
}

export class PiUpstreamError extends Error {
  readonly providerSource: 'operator' | 'user';
  readonly upstreamStatus: number | null;

  constructor(message: string, source: 'operator' | 'user' = 'operator') {
    super(message);
    this.name = PiUpstreamError.name;
    this.providerSource = source;
    this.upstreamStatus = parseUpstreamStatus(message);
  }
}

function parseUpstreamStatus(message: string): number | null {
  const match =
    /(?:status[=: ]+|HTTP\s+)(\d{3})\b/iu.exec(message) ??
    /\((\d{3})\)/u.exec(message);
  const raw = match?.[1];
  if (raw == null) return null;
  const status = Number(raw);
  return status >= 400 && status <= 599 ? status : null;
}

function normalizePiError(
  error: unknown,
  source: 'operator' | 'user' = 'operator',
): Error {
  if (error instanceof Error) {
    const status = (error as { status?: unknown }).status;
    const message =
      typeof status === 'number' &&
      !/status[=: ]|HTTP\s+\(?\d{3}/iu.test(error.message)
        ? `${error.message} (HTTP ${String(status)})`
        : error.message;
    return new PiUpstreamError(message, source);
  }
  return new PiUpstreamError(String(error), source);
}

export function createPiChatModel(
  binding: ModelExecutionBinding,
  options?: { guardedFetch?: typeof globalThis.fetch },
): BaseChatModel {
  return new AiChatModelWrapper(binding, options?.guardedFetch);
}

class AiChatModelWrapper extends PiAiChatModel {
  constructor(
    binding: ModelExecutionBinding,
    guardedFetch?: typeof globalThis.fetch,
  ) {
    super({
      binding,
      ...(guardedFetch != null ? { guardedFetch } : {}),
    });
  }
}
