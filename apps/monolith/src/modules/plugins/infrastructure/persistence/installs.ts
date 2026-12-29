import { Injectable } from '@nestjs/common';

import { mapPrismaKnownRequestError } from '../../../../common/helpers/prisma/prisma-result.utils.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { PluginInstall } from '../../../../common/contracts/prisma.js';
import type { PluginInstallState } from '../../domain/install/install.js';
import {
  InstallRepository,
  type PluginInstallWrite,
} from '../../domain/install/installs.js';

type InstallRow = Pick<
  PluginInstall,
  'pluginId' | 'version' | 'enabled' | 'revision' | 'updatedAt'
>;

const INSTALL_SELECT = [
  'pluginId',
  'version',
  'enabled',
  'revision',
  'updatedAt',
] as const;

@Injectable()
export class PrismaInstalls extends InstallRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUser(userId: string): Promise<PluginInstallState[]> {
    const rows = await this.prisma.orm.PluginInstall.where({ userId })
      .select(...INSTALL_SELECT)
      .all();
    return rows.map(toState);
  }

  async findOne(
    userId: string,
    pluginId: string,
  ): Promise<PluginInstallState | null> {
    const row = await this.prisma.orm.PluginInstall.where({
      userId,
      pluginId,
    })
      .select(...INSTALL_SELECT)
      .first();
    return row == null ? null : toState(row);
  }

  async upsert(write: PluginInstallWrite): Promise<PluginInstallState> {
    try {
      const row = await this.prisma.orm.PluginInstall.select(
        ...INSTALL_SELECT,
      ).upsert({
        conflictOn: ['userId', 'pluginId'],
        create: {
          userId: write.userId,
          pluginId: write.pluginId,
          version: write.version,
          enabled: write.enabled,
          revision: write.revision,
        },
        update: {
          version: write.version,
          enabled: write.enabled,
          revision: write.revision,
        },
      });
      return toState(row);
    } catch (error) {
      if (isUniqueConflict(error)) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'conflict',
            code: 'PLUGIN_REVISION_CONFLICT',
            args: { currentRevision: write.revision },
            cause: error,
          }),
        );
      }
      const failure = mapPrismaKnownRequestError(error);
      if (failure != null) {
        throw new DomainFailureException(failure);
      }
      throw error;
    }
  }
}

function isUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return code === '23505' || sqlState === '23505';
}

function toState(row: InstallRow): PluginInstallState {
  return {
    pluginId: row.pluginId,
    version: row.version,
    enabled: row.enabled,
    revision: row.revision,
    updatedAt: row.updatedAt,
  };
}
