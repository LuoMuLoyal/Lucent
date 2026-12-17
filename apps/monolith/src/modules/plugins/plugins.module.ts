import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { DirectoryController } from './adapters/http/directory.controller.js';
import { InstallsController } from './adapters/http/installs.controller.js';
import { DirectorySource } from './application/ports/directory-source.js';
import { ListDirectory } from './application/use_cases/list-directory.js';
import { ReadInstalls } from './application/use_cases/read-installs.js';
import { ResolveDisabledRuleIds } from './application/use_cases/resolve-disabled-rule-ids.js';
import { ResolveEnabledPluginTools } from './application/use_cases/resolve-enabled-plugin-tools.js';
import { SaveInstall } from './application/use_cases/save-install.js';
import { InstallRepository } from './domain/install/installs.js';
import { BundledIndex } from './infrastructure/directory/bundled-index.js';
import { PrismaInstalls } from './infrastructure/persistence/installs.js';

/**
 * Official plugin directory + per-user install/enable state.
 *
 * Directory content is the bundled Luminous `plugins/index.json` (Ajv-validated).
 * Install rows sync across devices like layouts. Enable/disable is never gated
 * by safetyCritical / removable metadata.
 */
@Module({
  imports: [AuthModule],
  controllers: [DirectoryController, InstallsController],
  providers: [
    PrismaInstalls,
    { provide: InstallRepository, useExisting: PrismaInstalls },
    BundledIndex,
    { provide: DirectorySource, useExisting: BundledIndex },
    ListDirectory,
    ReadInstalls,
    SaveInstall,
    ResolveDisabledRuleIds,
    ResolveEnabledPluginTools,
  ],
  exports: [
    DirectorySource,
    InstallRepository,
    ResolveDisabledRuleIds,
    ResolveEnabledPluginTools,
  ],
})
export class PluginsModule {}
