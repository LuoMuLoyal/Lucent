import { Injectable } from '@nestjs/common';

import { filterDirectory } from '../../domain/directory/compatibility.js';
import type {
  PluginBlockedRule,
  PluginDirectoryItem,
} from '../../domain/directory/entry.js';
import { DirectorySource, HOST_PLUGIN_API } from '../ports/directory-source.js';

export interface ListDirectoryResult {
  readonly items: PluginDirectoryItem[];
  readonly blocked: readonly PluginBlockedRule[];
}

@Injectable()
export class ListDirectory {
  constructor(private readonly directory: DirectorySource) {}

  execute(appVersion: string): ListDirectoryResult {
    const index = this.directory.loadIndex();
    const extras = this.directory.loadManifestExtras();
    return {
      items: filterDirectory(index, appVersion, HOST_PLUGIN_API, extras),
      blocked: index.blocked ?? [],
    };
  }
}
