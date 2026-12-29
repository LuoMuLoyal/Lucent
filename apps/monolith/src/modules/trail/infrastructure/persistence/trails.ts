import { Injectable, Logger } from '@nestjs/common';
import { and } from '@prisma/orm-postgres/orm-client';
import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
  type JsonValue,
} from '../../../../prisma/index.js';
import type { Trail } from '../../../../common/contracts/prisma.js';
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
    const storedPoints = toStoredPoints(points);
    const row = await this.prisma.orm.Trail.upsert({
      conflictOn: ['recordId'],
      create: {
        userId,
        recordId,
        points: storedPoints,
        pointCount: points.length,
        startedAt,
        endedAt,
      },
      update: {
        points: storedPoints,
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
    const row = await this.prisma.orm.Trail.where({ userId, recordId })
      .where((trail) => trail.record.some({ deletedAt: null }))
      .first();
    return row == null ? null : this.toData(row);
  }

  async deleteByRecord(userId: string, recordId: string): Promise<void> {
    await this.prisma.orm.Trail.where({ userId, recordId }).deleteAndCount();
  }

  async listByDateRange(query: TrailRangeQuery): Promise<TrailRangeResult> {
    const from = dateOnlyToDb(query.from);
    const to = dateOnlyToDb(query.to);
    const trails = this.prisma.orm.Trail.where({ userId: query.userId }).where(
      (trail) =>
        trail.record.some((record) =>
          and(
            record.userId.eq(query.userId),
            record.kind.eq('activity'),
            record.deletedAt.eq(null),
            record.occurredAt.gte(from),
            record.occurredAt.lte(to),
          ),
        ),
    );
    const [rows, counted] = await Promise.all([
      trails
        .select(
          'recordId',
          'pointCount',
          'startedAt',
          'endedAt',
          'createdAt',
          'updatedAt',
        )
        .include('record', (record) => record.select('occurredAt'))
        .orderBy([
          (row) => row.record.occurredAt.desc(),
          (row) => row.createdAt.desc(),
        ])
        .limit(query.limit)
        .all(),
      trails.aggregate((agg) => ({ n: agg.count() })),
    ]);

    const items: TrailSummary[] = rows.flatMap((row) => {
      if (row.record == null) return [];
      return [
        {
          recordId: row.recordId,
          occurredAt: dateOnlyFromDb(row.record.occurredAt),
          pointCount: row.pointCount,
          startedAt: row.startedAt,
          endedAt: row.endedAt,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
      ];
    });
    return { items, total: counted.n };
  }

  private toData(row: Trail): TrailData {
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

function toStoredPoints(points: TrailPoint[]): JsonValue {
  return points.map((point) => ({
    lat: point.lat,
    lng: point.lng,
    timestamp: point.timestamp,
    altitudeM: point.altitudeM,
    speedMps: point.speedMps,
  }));
}
