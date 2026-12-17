import { Injectable } from '@nestjs/common';

import type { PluginToolContribution } from '../../domain/directory/contributions.js';
import { DirectorySource } from '../ports/directory-source.js';
import { InstallRepository } from '../../domain/install/installs.js';

/**
 * Server `contributes.tools` for plugins the user currently has enabled.
 *
 * Missing install rows fall back to the manifest `defaultEnabled` flag.
 */
@Injectable()
export class ResolveEnabledPluginTools {
  constructor(
    private readonly directory: DirectorySource,
    private readonly installs: InstallRepository,
  ) {}

  async forUser(userId: string): Promise<readonly PluginToolContribution[]> {
    const tools = this.directory.loadToolContributions();
    if (tools.length === 0) return [];

    const installs = await this.installs.findByUser(userId);
    const byId = new Map(
      installs.map((row) => [row.pluginId, row.enabled] as const),
    );
    const extras = this.directory.loadManifestExtras();

    return tools.filter((tool) => {
      const installed = byId.get(tool.pluginId);
      if (installed !== undefined) return installed;
      return extras.get(tool.pluginId)?.defaultEnabled ?? false;
    });
  }
}
