import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import { normalizeSymptoms, type CycleType } from '../../domain/cycle/cycle.js';
import {
  Cycles,
  type CycleData,
  type CycleListQuery,
  type CycleListResult,
  type CyclePatch,
  type CycleWrite,
} from '../../domain/cycle/events.js';

interface CycleRow {
  id: string;
  userId: string;
  date: Date;
  type: string;
  flow: string | null;
  symptoms: Prisma.JsonValue;
  predicted: boolean;
  uncertain: boolean;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class PrismaCycles extends Cycles {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(query: CycleListQuery): Promise<CycleListResult> {
    const where: Prisma.CycleEventWhereInput = {
      userId: query.userId,
      date: { gte: query.from, lte: query.to },
    };
    const [rows, total] = await Promise.all([
      this.prisma.cycleEvent.findMany({
        where,
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        take: query.limit,
      }),
      this.prisma.cycleEvent.count({ where }),
    ]);
    return { items: rows.map(toCycleData), total };
  }

  async find(userId: string, id: string): Promise<CycleData | null> {
    const row = await this.prisma.cycleEvent.findFirst({
      where: { id, userId },
    });
    return row == null ? null : toCycleData(row);
  }

  async create(userId: string, input: CycleWrite): Promise<CycleData> {
    const row = await this.prisma.cycleEvent.create({
      data: {
        userId,
        date: input.date,
        type: input.type,
        flow: input.flow,
        symptoms: input.symptoms,
        predicted: input.predicted,
        uncertain: input.uncertain,
      },
    });
    return toCycleData(row);
  }

  async update(
    userId: string,
    id: string,
    patch: CyclePatch,
  ): Promise<CycleData | null> {
    const data: Prisma.CycleEventUpdateManyMutationInput = {};
    if (patch.date !== undefined) data.date = patch.date;
    if (patch.type !== undefined) data.type = patch.type;
    if (patch.flow !== undefined) data.flow = patch.flow;
    if (patch.symptoms !== undefined) data.symptoms = patch.symptoms;
    if (patch.predicted !== undefined) data.predicted = patch.predicted;
    if (patch.uncertain !== undefined) data.uncertain = patch.uncertain;
    const { count } = await this.prisma.cycleEvent.updateMany({
      where: { id, userId },
      data,
    });
    if (count === 0) return null;
    return this.find(userId, id);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.cycleEvent.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }
}

function toCycleData(row: CycleRow): CycleData {
  return {
    id: row.id,
    userId: row.userId,
    date: row.date,
    type: row.type as CycleType,
    flow: row.flow,
    symptoms: normalizeSymptoms(row.symptoms),
    predicted: row.predicted,
    uncertain: row.uncertain,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
