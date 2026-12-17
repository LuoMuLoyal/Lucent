import { Injectable } from '@nestjs/common';

import { Prisma } from '#generated/prisma/client.js';
import { mapPrismaKnownRequestError } from '../../../../common/helpers/prisma/prisma-result.utils.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { PluginInstallState } from '../../domain/install/install.js';
import {
  InstallRepository,
  type PluginInstallWrite,
} from '../../domain/install/installs.js';

interface InstallRow {
  pluginId: string;
  version: string;
  enabled: boolean;
  revision: number;
  updatedAt: Date;
}

@Injectable()
export class PrismaInstalls extends InstallRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUser(userId: string): Promise<PluginInstallState[]> {
    const rows = await this.prisma.pluginInstall.findMany({
      where: { userId },
      select: {
        pluginId: true,
        version: true,
        enabled: true,
        revision: true,
        updatedAt: true,
      },
    });
    return rows.map(toState);
  }

  async findOne(
    userId: string,
    pluginId: string,
  ): Promise<PluginInstallState | null> {
    const row = await this.prisma.pluginInstall.findUnique({
      where: { userId_pluginId: { userId, pluginId } },
      select: {
        pluginId: true,
        version: true,
        enabled: true,
        revision: true,
        updatedAt: true,
      },
    });
    return row == null ? null : toState(row);
  }

  async upsert(write: PluginInstallWrite): Promise<PluginInstallState> {
    try {
      const row = await this.prisma.pluginInstall.upsert({
        where: {
          userId_pluginId: {
            userId: write.userId,
            pluginId: write.pluginId,
          },
        },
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
        select: {
          pluginId: true,
          version: true,
          enabled: true,
          revision: true,
          updatedAt: true,
        },
      });
      return toState(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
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

function toState(row: InstallRow): PluginInstallState {
  return {
    pluginId: row.pluginId,
    version: row.version,
    enabled: row.enabled,
    revision: row.revision,
    updatedAt: row.updatedAt,
  };
}
