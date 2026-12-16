import { describe, expect, it } from 'vitest';
import {
  OPERATOR_AI_COMPAT_ALIAS,
  OPERATOR_AI_PROVIDER_CHOICES,
  isOperatorAiEnabled,
  resolveOperatorProtocol,
} from './operator-ai-protocol.js';

describe('resolveOperatorProtocol', () => {
  it('maps the legacy openai-compatible alias to openai-completions', () => {
    expect(resolveOperatorProtocol(OPERATOR_AI_COMPAT_ALIAS)).toBe(
      'openai-completions',
    );
  });

  it('passes through MODEL_PROTOCOLS values', () => {
    expect(resolveOperatorProtocol('anthropic-messages')).toBe(
      'anthropic-messages',
    );
    expect(resolveOperatorProtocol('openai-completions')).toBe(
      'openai-completions',
    );
  });

  it('treats empty / unknown as off', () => {
    expect(resolveOperatorProtocol('')).toBeNull();
    expect(resolveOperatorProtocol(null)).toBeNull();
    expect(resolveOperatorProtocol('not-a-protocol')).toBeNull();
  });
});

describe('isOperatorAiEnabled', () => {
  it('is true for alias and protocols', () => {
    expect(isOperatorAiEnabled('openai-compatible')).toBe(true);
    expect(isOperatorAiEnabled('google-generative-ai')).toBe(true);
  });

  it('is false when off', () => {
    expect(isOperatorAiEnabled('')).toBe(false);
  });
});

describe('OPERATOR_AI_PROVIDER_CHOICES', () => {
  it('includes empty, alias, and every MODEL_PROTOCOLS entry', () => {
    expect(OPERATOR_AI_PROVIDER_CHOICES[0]).toBe('');
    expect(OPERATOR_AI_PROVIDER_CHOICES).toContain('openai-compatible');
    expect(OPERATOR_AI_PROVIDER_CHOICES).toContain('anthropic-messages');
    expect(OPERATOR_AI_PROVIDER_CHOICES).toContain('bedrock-converse-stream');
  });
});
