import { Injectable, NotFoundException } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  ConnectorCredential,
  User,
  UserConnector,
} from '../../../../common/contracts/prisma.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import { ConnectorService } from '../../../connectors/index.js';
import type {
  AdminConnectorListQueryDto,
  AdminConnectorListResponseDto,
  AdminConnectorPatchDto,
  AdminConnectorProbeResponseDto,
  AdminConnectorSummaryDto,
} from '../../adapters/http/dto/connectors.js';

type ConnectorListRow = UserConnector & {
  user: Pick<User, 'email'> | null;
  credential: Pick<ConnectorCredential, 'connectorId'> | null;
  tools: number;
};

@Injectable()
export class AdminConnectorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly connectors: ConnectorService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(
    query: AdminConnectorListQueryDto,
  ): Promise<AdminConnectorListResponseDto> {
    const filtered = this.filtered(query);
    const [rows, counted] = await Promise.all([
      filtered
        .include('user', (user) => user.select('email'))
        .include('credential', (credential) =>
          credential.select('connectorId'),
        )
        .include('tools', (tools) => tools.count())
        .orderBy((row) => row.updatedAt.desc())
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      filtered.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return {
      items: rows.map((row) => this.toSummary(row)),
      total: counted.n,
      page: query.page,
      limit: query.limit,
    };
  }

  async get(id: string): Promise<AdminConnectorSummaryDto | null> {
    const row = await this.prisma.orm.UserConnector.where({ id })
      .include('user', (user) => user.select('email'))
      .include('credential', (credential) => credential.select('connectorId'))
      .include('tools', (tools) => tools.count())
      .first();
    return row == null ? null : this.toSummary(row);
  }

  async patch(
    actorUserId: string,
    id: string,
    patch: AdminConnectorPatchDto,
  ): Promise<AdminConnectorSummaryDto> {
    const owned = await this.requireOwned(id);
    await unwrapResult(
      this.connectors.update(owned.userId, id, {
        ...(patch.enabled === undefined ? {} : { enabled: patch.enabled }),
        ...(patch.displayName === undefined
          ? {}
          : { displayName: patch.displayName }),
      }),
    );
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.connectors.update',
        resourceType: 'user_connector',
        resourceId: id,
        metadata: {
          targetUserId: owned.userId,
          fields: Object.keys(patch),
        },
      }),
    );
    const summary = await this.get(id);
    if (summary == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Connector not found',
      });
    }
    return summary;
  }

  async probe(
    actorUserId: string,
    id: string,
  ): Promise<AdminConnectorProbeResponseDto> {
    const owned = await this.requireOwned(id);
    const result = await unwrapResult(
      this.connectors.probe(owned.userId, id),
    );
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.connectors.probe',
        resourceType: 'user_connector',
        resourceId: id,
        metadata: {
          targetUserId: owned.userId,
          ok: result.ok,
          status: result.status,
        },
      }),
    );
    const summary = await this.get(id);
    if (summary == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Connector not found',
      });
    }
    return {
      ok: result.ok,
      status: result.status,
      toolCount: result.toolCount,
      error: result.error,
      toolsPreserved: result.toolsPreserved,
      connector: summary,
    };
  }

  async remove(actorUserId: string, id: string): Promise<boolean> {
    const owned = await this.requireOwned(id);
    await unwrapResult(this.connectors.remove(owned.userId, id));
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.connectors.delete',
        resourceType: 'user_connector',
        resourceId: id,
        metadata: { targetUserId: owned.userId, slug: owned.slug },
      }),
    );
    return true;
  }

  private async requireOwned(
    id: string,
  ): Promise<{ userId: string; slug: string }> {
    const row = await this.prisma.orm.UserConnector.where({ id })
      .select('userId', 'slug')
      .first();
    if (row == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Connector not found',
      });
    }
    return row;
  }

  private filtered(query: AdminConnectorListQueryDto) {
    let collection = this.prisma.orm.UserConnector;
    if (query.userId !== undefined) {
      collection = collection.where({ userId: query.userId });
    }
    if (query.status !== undefined) {
      collection = collection.where({ lastStatus: query.status });
    }
    if (query.enabled !== undefined) {
      collection = collection.where({ enabled: query.enabled });
    }
    if (query.q !== undefined) {
      const pattern = `%${query.q}%`;
      collection = collection.where((row) =>
        or(
          row.slug.ilike(pattern),
          row.displayName.ilike(pattern),
          row.url.ilike(pattern),
          row.user.some((user) => user.email.ilike(pattern)),
        ),
      );
    }
    return collection;
  }

  private toSummary(row: ConnectorListRow): AdminConnectorSummaryDto {
    return {
      id: row.id,
      userId: row.userId,
      userEmail: row.user?.email ?? null,
      slug: row.slug,
      displayName: row.displayName,
      transport: row.transport,
      url: row.url,
      authMode: row.authMode,
      enabled: row.enabled,
      status: row.lastStatus as AdminConnectorSummaryDto['status'],
      lastError: row.lastError,
      lastProbedAt: row.lastProbedAt?.toISOString() ?? null,
      hasCredential: row.credential != null,
      toolCount: row.tools,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
