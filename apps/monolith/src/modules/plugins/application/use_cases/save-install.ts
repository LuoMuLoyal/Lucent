import { Injectable } from '@nestjs/common';

import type { DomainFailure } from '../../../../common/result/index.js';
import { errAsync, ResultAsync } from '../../../../common/result/index.js';
import type { PluginInstallState } from '../../domain/install/install.js';
import {
  nextRevision,
  validateRevisionPrecondition,
  validateSaveRequest,
} from '../../domain/install/install.js';
import { InstallRepository } from '../../domain/install/installs.js';
import { DirectorySource } from '../ports/directory-source.js';

export interface SaveInstallInput {
  readonly userId: string;
  readonly pluginId: string;
  readonly version: string;
  readonly enabled: boolean;
  readonly ifVersion: number | null;
}

export type SaveInstallResult =
  | { readonly saved: PluginInstallState }
  | { readonly conflict: PluginInstallState | null };

@Injectable()
export class SaveInstall {
  constructor(
    private readonly installs: InstallRepository,
    private readonly directory: DirectorySource,
  ) {}

  execute(
    input: SaveInstallInput,
  ): ResultAsync<SaveInstallResult, DomainFailure> {
    const shapeFailure = validateSaveRequest(
      {
        pluginId: input.pluginId,
        version: input.version,
        enabled: input.enabled,
        ifVersion: input.ifVersion,
      },
      {
        knownPlugin: this.directory.isKnownPlugin(input.pluginId),
      },
    );
    if (shapeFailure != null) return errAsync(shapeFailure);

    return ResultAsync.fromPromise(this.readAndWrite(input), (error) => {
      throw error;
    });
  }

  private async readAndWrite(
    input: SaveInstallInput,
  ): Promise<SaveInstallResult> {
    const stored = await this.installs.findOne(input.userId, input.pluginId);
    const preconditionFailure = validateRevisionPrecondition(
      stored,
      input.ifVersion,
    );
    if (preconditionFailure != null) {
      return { conflict: stored };
    }

    const saved = await this.installs.upsert({
      userId: input.userId,
      pluginId: input.pluginId,
      version: input.version,
      enabled: input.enabled,
      revision: nextRevision(stored),
    });
    return { saved };
  }
}
