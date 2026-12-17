import { describe, expect, it } from 'vitest';

import type { DirectorySource } from '../ports/directory-source.js';
import type { InstallRepository } from '../../domain/install/installs.js';
import { ResolveDisabledRuleIds } from './resolve-disabled-rule-ids.js';

describe('ResolveDisabledRuleIds', () => {
  const directory = {
    loadRulePackContributions: () => [
      {
        pluginId: 'luminous.lifestyle-rules',
        packId: 'lifestyle',
        ruleIds: ['water_behind_target', 'diet_imbalance'],
        defaultEnabled: true,
      },
    ],
  } as unknown as DirectorySource;

  it('keeps defaultEnabled packs active when there is no install row', async () => {
    const installs = {
      findByUser: () => Promise.resolve([]),
    } as unknown as InstallRepository;
    const resolve = new ResolveDisabledRuleIds(directory, installs);
    await expect(resolve.forUser('u1')).resolves.toEqual(new Set());
  });

  it('suppresses pack ruleIds when the install is disabled', async () => {
    const installs = {
      findByUser: () =>
        Promise.resolve([
          {
            pluginId: 'luminous.lifestyle-rules',
            version: '1.0.0',
            enabled: false,
            revision: 1,
            updatedAt: new Date(),
          },
        ]),
    } as unknown as InstallRepository;
    const resolve = new ResolveDisabledRuleIds(directory, installs);
    await expect(resolve.forUser('u1')).resolves.toEqual(
      new Set(['water_behind_target', 'diet_imbalance']),
    );
  });
});
