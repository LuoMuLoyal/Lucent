import { describe, expect, it } from 'vitest';

import { filterDirectory, selectCompatibleVersion } from './compatibility.js';
import type { PluginIndex } from './entry.js';

const index: PluginIndex = {
  schemaVersion: 1,
  generatedAt: '2026-12-17T00:00:00.000Z',
  plugins: [
    {
      id: 'luminous.safety-tip',
      name: { 'en-US': 'tip' },
      publisher: 'luminous',
      tier: 'official',
      kind: 'builtin',
      latest: '1.1.0',
      versions: [
        {
          version: '1.0.0',
          minAppVersion: '0.1.0',
          pluginApi: '^1',
          path: 'plugins/luminous.safety-tip/',
        },
        {
          version: '1.1.0',
          minAppVersion: '0.2.0',
          pluginApi: '^1',
          path: 'plugins/luminous.safety-tip/',
        },
      ],
    },
  ],
  blocked: [{ id: 'luminous.safety-tip', versions: '1.0.0', reason: 'test' }],
};

describe('selectCompatibleVersion', () => {
  it('falls back to an older compatible version when latest needs a newer app', () => {
    const chosen = selectCompatibleVersion(
      {
        ...index.plugins[0]!,
        versions: [
          {
            version: '1.0.0',
            minAppVersion: '0.1.0',
            pluginApi: '^1',
            path: 'a/',
          },
          {
            version: '1.1.0',
            minAppVersion: '0.2.0',
            pluginApi: '^1',
            path: 'b/',
          },
        ],
      },
      '0.1.0',
      '1.0.0',
      [],
    );
    expect(chosen?.version).toBe('1.0.0');
  });

  it('drops blocked versions', () => {
    const chosen = selectCompatibleVersion(
      index.plugins[0]!,
      '0.1.0',
      '1.0.0',
      index.blocked ?? [],
    );
    expect(chosen).toBeNull();
  });
});

describe('filterDirectory', () => {
  it('returns items with manifest extras when compatible', () => {
    const items = filterDirectory(
      {
        ...index,
        blocked: [],
      },
      '0.1.0',
      '1.0.0',
      new Map([
        [
          'luminous.safety-tip',
          {
            permissions: [{ scope: 'medicine.read', reason: 'tips' }],
            removable: true,
            safetyCritical: false,
            defaultEnabled: false,
          },
        ],
      ]),
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.version).toBe('1.0.0');
    expect(items[0]?.permissions).toHaveLength(1);
  });
});
