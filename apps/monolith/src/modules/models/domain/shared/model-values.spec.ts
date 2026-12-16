import {
  normalizeBaseUrl,
  parseCapabilities,
  parseThinkingConfig,
  supportsEffort,
} from './model-values.js';

describe('model values', () => {
  it('accepts conservative capability declarations and rejects empty input lists', () => {
    expect(
      parseCapabilities({
        input: ['text', 'image'],
        toolUse: true,
        structuredOutput: 'native',
      }),
    ).toEqual({
      input: ['text', 'image'],
      toolUse: true,
      structuredOutput: 'native',
    });
    expect(
      parseCapabilities({
        input: [],
        toolUse: true,
        structuredOutput: 'native',
      }),
    ).toBeNull();
    expect(
      parseCapabilities({
        input: ['image'],
        toolUse: true,
        structuredOutput: 'native',
      }),
    ).toBeNull();
    expect(
      parseCapabilities({
        input: ['text'],
        toolUse: 'yes',
        structuredOutput: 'native',
      }),
    ).toBeNull();
  });

  it('checks declared thinking efforts instead of assuming a global ladder', () => {
    const thinking = parseThinkingConfig({
      supported: true,
      defaultEffort: 'high',
      levels: [
        { effort: 'off', wire: 'none' },
        { effort: 'low', wire: 'low' },
        { effort: 'high', wire: 'high' },
      ],
    });
    expect(thinking).not.toBeNull();
    if (thinking == null) return;
    expect(supportsEffort(thinking, null)).toBe(true);
    expect(supportsEffort(thinking, 'off')).toBe(true);
    expect(supportsEffort(thinking, 'medium')).toBe(false);
    expect(
      parseThinkingConfig({
        supported: true,
        defaultEffort: 'max',
        levels: [{ effort: 'low', wire: 'low' }],
      }),
    ).toBeNull();
    expect(
      parseThinkingConfig({
        supported: false,
        defaultEffort: null,
        levels: [],
      }),
    ).toEqual({ supported: false, defaultEffort: null, levels: [] });
  });

  it('normalizes http(s) base URLs and rejects embedded secrets or fragments', () => {
    expect(normalizeBaseUrl('https://api.example.com/v1/')).toBe(
      'https://api.example.com/v1',
    );
    expect(normalizeBaseUrl('https://user:pass@api.example.com/v1')).toBeNull();
    expect(normalizeBaseUrl('https://api.example.com/v1#frag')).toBeNull();
    expect(normalizeBaseUrl('ftp://api.example.com')).toBeNull();
  });
});
