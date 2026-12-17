import type { PluginInstallState } from './install.js';

export interface PluginInstallWrite {
  readonly userId: string;
  readonly pluginId: string;
  readonly version: string;
  readonly enabled: boolean;
  readonly revision: number;
}

export abstract class InstallRepository {
  abstract findByUser(userId: string): Promise<PluginInstallState[]>;

  abstract findOne(
    userId: string,
    pluginId: string,
  ): Promise<PluginInstallState | null>;

  abstract upsert(write: PluginInstallWrite): Promise<PluginInstallState>;
}
