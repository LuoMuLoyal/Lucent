import { describe, expect, it } from 'vitest';

import type { DirectorySource } from '../ports/directory-source.js';
import type { InstallRepository } from '../../domain/install/installs.js';
import { ResolveEnabledPluginTools } from './resolve-enabled-plugin-tools.js';

describe('ResolveEnabledPluginTools', () => {
  const directory = {
    loadToolContributions: () => [
      {
        pluginId: 'luminous.health-ping-tool',
        name: 'plugin_health_ping',
        description: 'ping',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
    loadManifestExtras: () =>
      new Map([
        [
          'luminous.health-ping-tool',
          {
            permissions: [],
            removable: true,
            safetyCritical: false,
            defaultEnabled: false,
          },
        ],
      ]),
  } as unknown as DirectorySource;

  it('hides tools when defaultEnabled is false and there is no install', async () => {
    const installs = {
      findByUser: () => Promise.resolve([]),
    } as unknown as InstallRepository;
    const resolve = new ResolveEnabledPluginTools(directory, installs);
    await expect(resolve.forUser('u1')).resolves.toEqual([]);
  });

  it('returns tools when the install is enabled', async () => {
    const installs = {
      findByUser: () =>
        Promise.resolve([
          {
            pluginId: 'luminous.health-ping-tool',
            version: '1.0.0',
            enabled: true,
            revision: 1,
            updatedAt: new Date(),
          },
        ]),
    } as unknown as InstallRepository;
    const resolve = new ResolveEnabledPluginTools(directory, installs);
    const tools = await resolve.forUser('u1');
    expect(tools).toHaveLength(1);
    expect(tools[0]?.name).toBe('plugin_health_ping');
  });
});
