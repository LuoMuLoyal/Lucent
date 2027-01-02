/**
 * Loads and Ajv-validates the bundled Luminous official plugin index.
 * Schemas are the same JSON Schema documents shipped in Luminous/plugins/schemas.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Ajv2020 } from 'ajv/dist/2020.js';
import * as ajvFormats from 'ajv-formats';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { DirectorySource } from '../../application/ports/directory-source.js';
import type { ManifestExtras } from '../../domain/directory/compatibility.js';
import type {
  PluginRulePackContribution,
  PluginToolContribution,
} from '../../domain/directory/contributions.js';
import {
  emptyPluginContributions,
  type PluginIndex,
  type PluginManifestContributions,
} from '../../domain/directory/entry.js';

type AddFormats = (ajv: InstanceType<typeof Ajv2020>) => unknown;
const addFormatsModule = ajvFormats as unknown as {
  default?: AddFormats;
} & AddFormats;
const addFormats: AddFormats =
  typeof addFormatsModule.default === 'function'
    ? addFormatsModule.default
    : addFormatsModule;

interface RawManifest {
  readonly id: string;
  readonly description?: Record<string, string>;
  readonly permissions?: readonly {
    readonly scope: string;
    readonly resources?: readonly string[];
    readonly reason: string;
  }[];
  readonly distribution: {
    readonly removable: boolean;
    readonly safetyCritical: boolean;
    readonly defaultEnabled: boolean;
  };
  readonly network?: {
    readonly allowedDomains?: readonly string[];
  };
  readonly contributes?: PluginManifestContributions;
  readonly dependencies?: {
    readonly plugins?: readonly string[];
  };
}

@Injectable()
export class BundledIndex extends DirectorySource implements OnModuleInit {
  private readonly logger = new Logger(BundledIndex.name);
  private index: PluginIndex | null = null;
  private extras = new Map<string, ManifestExtras>();
  private tools: PluginToolContribution[] = [];
  private rulePacks: PluginRulePackContribution[] = [];

  onModuleInit(): void {
    this.load();
  }

  loadIndex(): PluginIndex {
    if (this.index == null) this.load();
    if (this.index == null) {
      // eslint-disable-next-line error-handling/no-bare-throw-error -- module init invariant
      throw new Error('Plugin index failed to load');
    }
    return this.index;
  }

  loadManifestExtras(): ReadonlyMap<string, ManifestExtras> {
    if (this.index == null) this.load();
    return this.extras;
  }

  isKnownPlugin(pluginId: string): boolean {
    return this.loadIndex().plugins.some((entry) => entry.id === pluginId);
  }

  loadToolContributions(): readonly PluginToolContribution[] {
    if (this.index == null) this.load();
    return this.tools;
  }

  loadRulePackContributions(): readonly PluginRulePackContribution[] {
    if (this.index == null) this.load();
    return this.rulePacks;
  }

  private load(): void {
    const here = dirname(fileURLToPath(import.meta.url));
    const ajv = new Ajv2020({
      allErrors: true,
      strict: false,
      useDefaults: true,
    });
    addFormats(ajv);

    const indexSchema = JSON.parse(
      readFileSync(join(here, 'schemas/index.schema.json'), 'utf8'),
    ) as object;
    const pluginSchema = JSON.parse(
      readFileSync(join(here, 'schemas/plugin.schema.json'), 'utf8'),
    ) as object;
    const validateIndex = ajv.compile(indexSchema);
    const validatePlugin = ajv.compile(pluginSchema);

    const rawIndex = JSON.parse(
      readFileSync(join(here, 'index.json'), 'utf8'),
    ) as unknown;
    if (!validateIndex(rawIndex)) {
      const message = ajv.errorsText(validateIndex.errors);
      this.logger.error(`plugin index failed schema validation: ${message}`);
      // eslint-disable-next-line error-handling/no-bare-throw-error -- module init invariant
      throw new Error(`Invalid bundled plugin index: ${message}`);
    }

    const index = rawIndex as PluginIndex;
    const extras = new Map<string, ManifestExtras>();
    const tools: PluginToolContribution[] = [];
    const rulePacks: PluginRulePackContribution[] = [];

    for (const entry of index.plugins) {
      const manifestPath = join(here, `${entry.id}.json`);
      const rawManifest = JSON.parse(
        readFileSync(manifestPath, 'utf8'),
      ) as unknown;
      if (!validatePlugin(rawManifest)) {
        const message = ajv.errorsText(validatePlugin.errors);
        this.logger.error(
          `plugin manifest ${entry.id} failed schema validation: ${message}`,
        );
        // eslint-disable-next-line error-handling/no-bare-throw-error -- module init invariant
        throw new Error(`Invalid plugin manifest ${entry.id}: ${message}`);
      }
      const manifest = rawManifest as RawManifest;
      extras.set(entry.id, {
        ...(manifest.description !== undefined
          ? { description: manifest.description }
          : {}),
        permissions: manifest.permissions ?? [],
        removable: manifest.distribution.removable,
        safetyCritical: manifest.distribution.safetyCritical,
        defaultEnabled: manifest.distribution.defaultEnabled,
        network: {
          allowedDomains: manifest.network?.allowedDomains ?? [],
        },
        contributions: manifest.contributes ?? emptyPluginContributions,
        dependencies: {
          plugins: manifest.dependencies?.plugins ?? [],
        },
      });

      for (const tool of manifest.contributes?.tools ?? []) {
        tools.push({
          pluginId: entry.id,
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        });
      }

      for (const rule of manifest.contributes?.rules ?? []) {
        if (rule.id == null || rule.ruleIds == null) continue;
        rulePacks.push({
          pluginId: entry.id,
          packId: rule.id,
          ruleIds: rule.ruleIds,
          defaultEnabled: manifest.distribution.defaultEnabled,
        });
      }
    }

    this.index = index;
    this.extras = extras;
    this.tools = tools;
    this.rulePacks = rulePacks;
    this.logger.log(
      `Loaded plugin directory (${String(index.plugins.length)} official plugins)`,
    );
  }
}
