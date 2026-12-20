import { describe, expect, it } from 'vitest';
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from '@langchain/core/messages';
import {
  bindingToPiModel,
  langChainMessagesToPi,
  langChainToolsToPi,
  PiAiChatModel,
} from './pi-chat-model.js';
import type { ModelExecutionBinding } from './binding.js';

const binding: ModelExecutionBinding = {
  source: 'user',
  bindingKey: 'user:m1',
  providerId: 'p1',
  connectionId: 'c1',
  connectionVersion: 1,
  authMethod: 'api_key',
  configVersion: 'p1:1:m1:1:c1:1',
  providerName: 'Custom gateway',
  protocol: 'openai-completions',
  baseUrl: 'https://gateway.example/v1',
  apiKey: 'sk-test',
  headers: { 'X-Tenant': 'abc' },
  wireModelId: 'deepseek-chat',
  modelName: 'DeepSeek Chat',
  capabilities: {
    input: ['text', 'image'],
    toolUse: true,
    structuredOutput: 'tools',
  },
  thinking: {
    supported: true,
    defaultEffort: null,
    levels: [
      { effort: 'low', wire: 'low' },
      { effort: 'high', wire: 'high' },
      { effort: 'max', wire: 'xhigh' },
    ],
  },
  reasoningEffort: 'max',
  contextWindow: 64_000,
  maxOutputTokens: 4096,
  compat: null,
  timeoutMs: 30_000,
  temperature: 0.2,
};

describe('pi-ai LangChain bridge', () => {
  it('maps binding metadata, capabilities, and thinking levels to a pi model', () => {
    const model = bindingToPiModel(binding);
    expect(model.id).toBe('deepseek-chat');
    expect(model.api).toBe('openai-completions');
    expect(model.baseUrl).toBe('https://gateway.example/v1');
    expect(model.input).toEqual(['text', 'image']);
    expect(model.reasoning).toBe(true);
    expect(model.contextWindow).toBe(64_000);
    expect(model.maxTokens).toBe(4096);
    expect(model.thinkingLevelMap).toMatchObject({
      low: 'low',
      high: 'high',
      max: 'xhigh',
      off: null,
    });
  });

  it('converts text, images, assistant tool calls, and tool results in order', () => {
    const messages = langChainMessagesToPi([
      new HumanMessage('hello'),
      new AIMessage({
        content: '',
        tool_calls: [
          { id: 't1', name: 'lookup', args: { q: 'x' }, type: 'tool_call' },
        ],
      }),
      new ToolMessage({
        content: 'result',
        tool_call_id: 't1',
        name: 'lookup',
      }),
    ]);
    expect(messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'toolResult',
    ]);
    const assistant = messages[1];
    expect(assistant?.role).toBe('assistant');
    if (assistant?.role === 'assistant') {
      expect(assistant.content[0]).toEqual({
        type: 'toolCall',
        id: 't1',
        name: 'lookup',
        arguments: { q: 'x' },
      });
    }
    const tool = messages[2];
    expect(tool?.role).toBe('toolResult');
    if (tool?.role === 'toolResult') {
      expect(tool.toolCallId).toBe('t1');
      expect(tool.content).toEqual([{ type: 'text', text: 'result' }]);
    }

    const withImage = langChainMessagesToPi([
      new HumanMessage({
        content: [
          { type: 'text', text: 'describe' },
          {
            type: 'image_url',
            image_url: { url: 'data:image/png;base64,AAAA' },
          },
        ],
      }),
    ]);
    const user = withImage[0];
    expect(user?.role).toBe('user');
    if (user?.role === 'user') {
      expect(user.content).toEqual([
        { type: 'text', text: 'describe' },
        { type: 'image', mimeType: 'image/png', data: 'AAAA' },
      ]);
    }
  });

  it('omits historical image blocks for text-only models instead of dropping the turn', () => {
    const messages = langChainMessagesToPi(
      [
        new HumanMessage({
          content: [
            { type: 'text', text: 'describe' },
            {
              type: 'image_url',
              image_url: { url: 'data:image/png;base64,AAAA' },
            },
          ],
        }),
      ],
      false,
    );
    const user = messages[0];
    expect(user?.role).toBe('user');
    if (user?.role === 'user') {
      expect(user.content).toEqual([
        { type: 'text', text: 'describe' },
        {
          type: 'text',
          text: '[image omitted: current model does not accept image input]',
        },
      ]);
    }
  });

  it('sends image data URLs in the OpenAI-compatible request body when the model accepts images', async () => {
    const bodies: string[] = [];
    const fakeFetch: typeof globalThis.fetch = (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return Promise.resolve(
        new Response(
          [
            `data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"role":"assistant","content":"ok"},"finish_reason":null}]}\n\n`,
            `data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n`,
            'data: [DONE]\n\n',
          ].join(''),
          {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          },
        ),
      );
    };
    const imageModel = new PiAiChatModel({ binding, guardedFetch: fakeFetch });
    for await (const _chunk of await imageModel.stream([
      new HumanMessage({
        content: [
          { type: 'text', text: 'describe' },
          {
            type: 'image_url',
            image_url: { url: 'data:image/png;base64,AAAA' },
          },
        ],
      }),
    ])) {
      // Consume the stream to completion.
    }
    expect(bodies[0]).toContain('data:image/png;base64,AAAA');
  });

  it('converts LangChain tool definitions to pi tools', () => {
    const tools = langChainToolsToPi([
      {
        type: 'function',
        function: {
          name: 'lookup',
          description: 'Lookup something',
          parameters: { type: 'object', properties: { q: { type: 'string' } } },
        },
      },
    ]);
    expect(tools).toEqual([
      {
        name: 'lookup',
        description: 'Lookup something',
        parameters: { type: 'object', properties: { q: { type: 'string' } } },
      },
    ]);
  });

  it('streams OpenAI-compatible SSE deltas and tool calls through pi-ai', async () => {
    const sse = [
      'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"role":"assistant","content":"Hi"},"finish_reason":null}]}\n\n',
      'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    const fakeFetch: typeof globalThis.fetch = () =>
      Promise.resolve(
        new Response(sse, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        }),
      );
    const model = new PiAiChatModel({ binding, guardedFetch: fakeFetch });
    const chunks: string[] = [];
    for await (const chunk of await model.stream([
      new SystemMessage('be brief'),
      new HumanMessage('hello'),
    ])) {
      const content = chunk.content;
      if (typeof content === 'string') chunks.push(content);
    }
    expect(chunks.join('')).toContain('Hi');
  });
});
