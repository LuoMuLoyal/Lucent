import { describe, expect, it } from 'vitest';
import { CAPABILITY_CATALOG } from './catalog.js';
import {
  buildCapabilityPresetsDocument,
  CAPABILITY_PRESETS,
  resolvePresetComposeProfiles,
} from './presets.js';

describe('capability presets', () => {
  it('covers every catalog slot in each preset', () => {
    const slotIds = CAPABILITY_CATALOG.map((slot) => slot.id);
    for (const preset of CAPABILITY_PRESETS) {
      expect(Object.keys(preset.values).sort()).toEqual([...slotIds].sort());
    }
  });

  it('derives compose profiles for lite / standard / full', () => {
    const lite = CAPABILITY_PRESETS.find((p) => p.id === 'lite')!;
    const standard = CAPABILITY_PRESETS.find((p) => p.id === 'standard')!;
    const full = CAPABILITY_PRESETS.find((p) => p.id === 'full')!;

    expect(resolvePresetComposeProfiles(lite.values)).toEqual([]);
    expect(resolvePresetComposeProfiles(standard.values)).toEqual([
      'lightrag',
      'observability',
      'rustfs',
    ]);
    expect(resolvePresetComposeProfiles(full.values)).toEqual([
      'lightrag',
      'mem0',
      'observability',
      'rustfs',
    ]);
  });

  it('serializes presets with composeProfiles for capabilities.json', () => {
    const doc = buildCapabilityPresetsDocument();
    expect(doc.map((p) => p.id)).toEqual(['lite', 'standard', 'full']);
    expect(doc.find((p) => p.id === 'lite')?.values['storage']).toBe('local');
    expect(doc.find((p) => p.id === 'standard')?.composeProfiles).toContain(
      'rustfs',
    );
  });
});
