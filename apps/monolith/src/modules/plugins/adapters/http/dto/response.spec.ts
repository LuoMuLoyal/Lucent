import { describe, expect, it } from 'vitest';

import { pluginDirectoryResponseSchema } from './response.js';

const baseItem = {
  id: 'luminous.demo',
  name: { 'en-US': 'Demo' },
  publisher: 'luminous',
  tier: 'official',
  kind: 'builtin',
  version: '1.0.0',
  minAppVersion: '0.1.0',
  pluginApi: '^1',
  path: 'plugins/luminous.demo/',
  permissions: [],
  removable: true,
  safetyCritical: false,
  defaultEnabled: false,
  network: { allowedDomains: [] },
  contributions: {
    components: [],
    layoutTemplates: [],
    skills: [],
    connectors: [],
    tools: [],
    rules: [],
    settings: [
      {
        key: 'mode',
        type: 'select',
        title: { 'en-US': 'Mode' },
        description: { 'en-US': 'Run mode' },
        defaultValue: 'a',
        options: [{ value: 'a', label: { 'en-US': 'Mode A' } }],
      },
    ],
    models: [],
    assets: [
      {
        id: 'layout',
        path: 'layouts/default.json',
        kind: 'layout',
        sha256: 'a'.repeat(64),
      },
    ],
  },
};

describe('plugin directory response schema', () => {
  it('accepts typed settings and assets', () => {
    const parsed = pluginDirectoryResponseSchema.parse({
      items: [baseItem],
      blocked: [],
    });
    expect(parsed.items[0]?.contributions.settings[0]?.type).toBe('select');
    expect(parsed.items[0]?.contributions.assets[0]?.kind).toBe('layout');
  });

  it('rejects unknown setting types', () => {
    const invalid = structuredClone(baseItem);
    (invalid.contributions.settings as unknown[]) = [
      {
        key: 'mode',
        type: 'banana',
        title: { 'en-US': 'Mode' },
      },
    ];
    expect(() =>
      pluginDirectoryResponseSchema.parse({ items: [invalid], blocked: [] }),
    ).toThrow();
  });
});
