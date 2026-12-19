import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { nonDeleted, toInputJsonValue } from '../../../../common/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  normalizeTrailPoints,
  type TrailPoint,
} from '../../domain/trail/trail.js';
import {
  Trails,
  type TrailData,
  type TrailRangeQuery,
  type TrailRangeResult,
  type TrailSummary,
} from '../../domain/trail/trails.js';

interface TrailRow {
  recordId: string;
  points: Prisma.JsonValue;
  pointCount: number;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Prisma 实现：一条活动记录一条轨迹，写入即整体替换。 */
@Injectable()
export class PrismaTrails extends Trails {
  private readonly logger = new Logger(PrismaTrails.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async upsert(
    userId: string,
    recordId: string,
    points: TrailPoint[],
  ): Promise<TrailData> {
    const first = points[0];
    const last = points[points.length - 1];
    const startedAt = first ? new Date(first.timestamp) : null;
    const endedAt = last ? new Date(last.timestamp) : null;
    const row = await this.prisma.trail.upsert({
      where: { recordId },
      create: {
        userId,
        recordId,
        points: toInputJsonValue(points),
        pointCount: points.length,
        startedAt,
        endedAt,
      },
      update: {
        points: toInputJsonValue(points),
        pointCount: points.length,
        startedAt,
        endedAt,
      },
    });
    return this.toData(row);
  }

  async findByRecord(
    userId: string,
    recordId: string,
  ): Promise<TrailData | null> {
    const row = await this.prisma.trail.findFirst({
      where: {
        userId,
        recordId,
        record: { ...nonDeleted },
      },
    });
    return row == null ? null : this.toData(row);
  }

  async deleteByRecord(userId: string, recordId: string): Promise<void> {
    await this.prisma.trail.deleteMany({
      where: { userId, recordId },
    });
  }

  async listByDateRange(query: TrailRangeQuery): Promise<TrailRangeResult> {
    const where: Prisma.TrailWhereInput = {
      userId: query.userId,
      record: {
        userId: query.userId,
        kind: 'activity',
        ...nonDeleted,
        occurredAt: { gte: query.from, lte: query.to },
      },
    };
    const [rows, total] = await Promise.all([
      this.prisma.trail.findMany({
        where,
        select: {
          recordId: true,
          pointCount: true,
          startedAt: true,
          endedAt: true,
          createdAt: true,
          updatedAt: true,
          record: { select: { occurredAt: true } },
        },
        orderBy: [{ record: { occurredAt: 'desc' } }, { createdAt: 'desc' }],
        take: query.limit,
      }),
      this.prisma.trail.count({ where }),
    ]);

    const items: TrailSummary[] = rows.map((row) => ({
      recordId: row.recordId,
      occurredAt: row.record.occurredAt,
      pointCount: row.pointCount,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
    return { items, total };
  }

  private toData(row: TrailRow): TrailData {
    const normalized = normalizeTrailPoints(row.points);
    if (!normalized.ok) {
      this.logger.warn(
        `Stored trail points for record ${row.recordId} are invalid (${normalized.problem}); returning empty points`,
      );
    }
    return {
      recordId: row.recordId,
      points: normalized.ok ? normalized.points : [],
      pointCount: row.pointCount,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
