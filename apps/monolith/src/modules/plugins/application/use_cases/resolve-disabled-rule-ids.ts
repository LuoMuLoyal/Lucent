import { Injectable } from '@nestjs/common';

import { DirectorySource } from '../ports/directory-source.js';
import { InstallRepository } from '../../domain/install/installs.js';

/**
 * Rule ids owned by a plugin pack that is currently disabled for the user.
 *
 * Packs with `defaultEnabled: true` and no install row stay enabled (product
 * default). An explicit install with `enabled: false` suppresses their rules.
 */
@Injectable()
export class ResolveDisabledRuleIds {
  constructor(
    private readonly directory: DirectorySource,
    private readonly installs: InstallRepository,
  ) {}

  async forUser(userId: string): Promise<ReadonlySet<string>> {
    const packs = this.directory.loadRulePackContributions();
    if (packs.length === 0) return new Set();

    const installs = await this.installs.findByUser(userId);
    const byId = new Map(
      installs.map((row) => [row.pluginId, row.enabled] as const),
    );

    const disabled = new Set<string>();
    for (const pack of packs) {
      const enabled = byId.get(pack.pluginId) ?? pack.defaultEnabled;
      if (enabled) continue;
      for (const ruleId of pack.ruleIds) {
        disabled.add(ruleId);
      }
    }
    return disabled;
  }
}
