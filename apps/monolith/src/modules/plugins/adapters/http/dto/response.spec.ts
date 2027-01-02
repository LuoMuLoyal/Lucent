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
  dependencies: { plugins: ['luminous.medicine-core'] },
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
    tabs: [
      {
        id: 'today',
        path: '/',
        title: { 'zh-CN': '今日', 'en-US': 'Today' },
        group: { 'zh-CN': '日常', 'en-US': 'Daily' },
        icon: 'house',
        order: 0,
        public: true,
      },
    ],
    services: [
      {
        id: 'demo.service',
        title: { 'zh-CN': '演示服务', 'en-US': 'Demo service' },
      },
    ],
    routes: [
      {
        id: 'demo.page',
        path: '/plugin-demo',
        title: { 'en-US': 'Demo' },
        component: 'demo.page_card',
        public: true,
      },
    ],
    actions: [
      {
        id: 'scan.ocr',
        title: { 'en-US': 'OCR' },
        description: { 'en-US': 'Scan medicine box' },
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
    expect(parsed.items[0]?.contributions.services[0]?.id).toBe('demo.service');
    expect(parsed.items[0]?.dependencies.plugins).toEqual([
      'luminous.medicine-core',
    ]);
    expect(parsed.items[0]?.contributions.tabs[0]?.order).toBe(0);
    expect(parsed.items[0]?.contributions.tabs[0]?.group?.['en-US']).toBe(
      'Daily',
    );
    expect(parsed.items[0]?.contributions.routes[0]?.public).toBe(true);
    expect(parsed.items[0]?.contributions.actions[0]?.id).toBe('scan.ocr');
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
