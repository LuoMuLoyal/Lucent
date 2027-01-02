import { describe, expect, it } from 'vitest';

import { BundledIndex } from './bundled-index.js';

describe('BundledIndex manifest contributions', () => {
  it('exposes full contributes blocks and network declarations', () => {
    const source = new BundledIndex();
    source.onModuleInit();
    const extras = source.loadManifestExtras();

    const todayCore = extras.get('luminous.today-core');
    expect(
      todayCore?.contributions?.components.map((component) => component.id),
    ).toContain('daily.greeting');

    const healthKit = extras.get('luminous.health-kit');
    expect(
      healthKit?.contributions?.components.map((component) => component.id),
    ).toContain('calendar.heatmap');

    const notes = extras.get('luminous.notes-connector');
    expect(notes?.contributions?.connectors[0]?.slug).toBe('notes');

    const ocr = extras.get('luminous.ocr');
    expect(ocr?.network?.allowedDomains).toEqual([]);
    expect(ocr?.contributions?.models[0]?.['id']).toBe('paddle-ocr');
    expect(ocr?.contributions?.actions[0]?.id).toBe('scan.ocr');
    expect(ocr?.dependencies?.plugins).toEqual(['luminous.medicine-core']);
    const today = extras.get('luminous.today-core');
    expect(today?.contributions?.tabs[0]?.id).toBe('today');
    expect(today?.contributions?.tabs[0]?.public).toBe(true);

    const todayLayout = extras.get('luminous.today-focus-layout');
    expect(todayLayout?.contributions?.layoutTemplates[0]?.surface).toBe(
      'today',
    );
    const storage = extras.get('luminous.storage-core');
    expect(
      storage?.contributions?.services.map((service) => service.id),
    ).toEqual(['storage.kv', 'storage.database', 'media.image_compression']);
    expect(todayCore?.contributions?.assets[0]?.id).toBe('default-layout');
    expect(todayCore?.contributions?.assets[0]?.kind).toBe('layout');
  });
});
