import { describe, expect, it } from 'vitest';
import { EnvKey } from '../env/env-keys.enum.js';
import {
  CAPABILITY_CATALOG,
  resolveCapabilityDeclarations,
} from './catalog.js';

describe('capability catalog', () => {
  it('lists toggle and choice slots without duplicate ids', () => {
    const ids = CAPABILITY_CATALOG.map((slot) => slot.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CAPABILITY_CATALOG.some((s) => s.kind === 'toggle')).toBe(true);
    expect(CAPABILITY_CATALOG.some((s) => s.kind === 'choice')).toBe(true);
  });

  it('resolves toggles and choices from env overlay', () => {
    const declared = resolveCapabilityDeclarations({
      [EnvKey.LIGHTRAG_ENABLED]: 'true',
      [EnvKey.STORAGE_PROVIDER]: 'local',
      [EnvKey.JPUSH_ENABLED]: 'false',
      [EnvKey.ADMIN_API_ENABLED]: 'true',
    });

    expect(declared.find((c) => c.id === 'lightrag')?.declared).toBe(true);
    expect(declared.find((c) => c.id === 'storage')?.declared).toBe('local');
    expect(declared.find((c) => c.id === 'jpush')?.declared).toBe(false);
    expect(declared.find((c) => c.id === 'admin_api')?.declared).toBe(true);
  });

  it('accepts boolean snapshot overrides for toggles', () => {
    const declared = resolveCapabilityDeclarations({
      [EnvKey.MEM0_ENABLED]: false,
    });
    expect(declared.find((c) => c.id === 'mem0')?.declared).toBe(false);
  });
});
