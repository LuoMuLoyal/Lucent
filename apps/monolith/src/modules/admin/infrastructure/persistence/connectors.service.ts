import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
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

type ConnectorListRow = {
  id: string;
  userId: string;
  slug: string;
  displayName: string;
  transport: string;
  url: string;
  authMode: string;
  enabled: boolean;
  lastStatus: string;
  lastError: string | null;
  lastProbedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  user: { email: string | null } | null;
  credential: { connectorId: string } | null;
  _count: { tools: number };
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
    const where = this.buildWhere(query);
    const [rows, total] = await Promise.all([
      this.prisma.userConnector.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          user: { select: { email: true } },
          credential: { select: { connectorId: true } },
          _count: { select: { tools: true } },
        },
      }),
      this.prisma.userConnector.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.toSummary(row)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async get(id: string): Promise<AdminConnectorSummaryDto | null> {
    const row = await this.prisma.userConnector.findUnique({
      where: { id },
      include: {
        user: { select: { email: true } },
        credential: { select: { connectorId: true } },
        _count: { select: { tools: true } },
      },
    });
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
    const row = await this.prisma.userConnector.findUnique({
      where: { id },
      select: { userId: true, slug: true },
    });
    if (row == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Connector not found',
      });
    }
    return row;
  }

  private buildWhere(
    query: AdminConnectorListQueryDto,
  ): Prisma.UserConnectorWhereInput {
    return {
      ...(query.userId === undefined ? {} : { userId: query.userId }),
      ...(query.status === undefined ? {} : { lastStatus: query.status }),
      ...(query.enabled === undefined ? {} : { enabled: query.enabled }),
      ...(query.q === undefined
        ? {}
        : {
            OR: [
              { slug: { contains: query.q, mode: 'insensitive' } },
              { displayName: { contains: query.q, mode: 'insensitive' } },
              { url: { contains: query.q, mode: 'insensitive' } },
              { user: { email: { contains: query.q, mode: 'insensitive' } } },
            ],
          }),
    };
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
      toolCount: row._count.tools,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
