import {
  decodeCursor,
  encodeCursor,
  parseProviderConfig,
  splitPage,
  validateProviderTarget,
} from './provider.js';

describe('provider domain', () => {
  it('requires explicit protocol and normalized base URL for custom providers', () => {
    expect(
      validateProviderTarget({
        templateKey: null,
        protocol: null,
        baseUrl: 'https://example.com/v1',
      }).ok,
    ).toBe(false);
    expect(
      validateProviderTarget({
        templateKey: null,
        protocol: 'openai-completions',
        baseUrl: 'https://example.com/v1/',
      }),
    ).toEqual({
      ok: true,
      value: {
        protocol: 'openai-completions',
        baseUrl: 'https://example.com/v1',
      },
    });
  });

  it('rejects unknown keys in provider config JSON', () => {
    expect(parseProviderConfig({ region: 'us-east-1', project: 'p' })).toEqual({
      region: 'us-east-1',
      project: 'p',
    });
    expect(parseProviderConfig({ unexpected: 'x' })).toBeNull();
    expect(parseProviderConfig({ region: '' })).toBeNull();
  });

  it('round-trips stable cursors and reports truncation', () => {
    const first = { id: 'a', createdAt: new Date('2026-01-01T00:00:00.000Z') };
    const second = { id: 'b', createdAt: new Date('2026-01-02T00:00:00.000Z') };
    expect(decodeCursor(encodeCursor(first))).toEqual({
      createdAt: '2026-01-01T00:00:00.000Z',
      id: 'a',
    });
    expect(decodeCursor('not-a-cursor')).toBeNull();
    const page = splitPage([first, second], 1, (row) => row);
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBe('2026-01-01T00:00:00.000Z|a');
  });
});
