import { Injectable } from '@nestjs/common';
import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
} from '../../../../prisma/index.js';
import type {
  CycleEvent,
  CycleType,
} from '../../../../common/contracts/prisma.js';
import { normalizeSymptoms } from '../../domain/cycle/cycle.js';
import {
  Cycles,
  type CycleData,
  type CycleListQuery,
  type CycleListResult,
  type CyclePatch,
  type CycleWrite,
} from '../../domain/cycle/events.js';

@Injectable()
export class PrismaCycles extends Cycles {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(query: CycleListQuery): Promise<CycleListResult> {
    const from = dateOnlyToDb(query.from);
    const to = dateOnlyToDb(query.to);
    const events = this.prisma.orm.CycleEvent.where({ userId: query.userId })
      .where((row) => row.date.gte(from))
      .where((row) => row.date.lte(to));
    const [rows, counted] = await Promise.all([
      events
        .orderBy([(row) => row.date.asc(), (row) => row.createdAt.asc()])
        .limit(query.limit)
        .all(),
      events.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return { items: rows.map(toCycleData), total: counted.n };
  }

  async find(userId: string, id: string): Promise<CycleData | null> {
    const row = await this.prisma.orm.CycleEvent.where({ id, userId }).first();
    return row == null ? null : toCycleData(row);
  }

  async create(userId: string, input: CycleWrite): Promise<CycleData> {
    const row = await this.prisma.orm.CycleEvent.create({
      userId,
      date: dateOnlyToDb(input.date),
      type: input.type,
      flow: input.flow,
      symptoms: input.symptoms,
      predicted: input.predicted,
      uncertain: input.uncertain,
    });
    return toCycleData(row);
  }

  async update(
    userId: string,
    id: string,
    patch: CyclePatch,
  ): Promise<CycleData | null> {
    const data: {
      date?: string;
      type?: CycleType;
      flow?: string | null;
      symptoms?: string[];
      predicted?: boolean;
      uncertain?: boolean;
    } = {};
    if (patch.date !== undefined) data.date = dateOnlyToDb(patch.date);
    if (patch.type !== undefined) data.type = patch.type;
    if (patch.flow !== undefined) data.flow = patch.flow;
    if (patch.symptoms !== undefined) data.symptoms = patch.symptoms;
    if (patch.predicted !== undefined) data.predicted = patch.predicted;
    if (patch.uncertain !== undefined) data.uncertain = patch.uncertain;
    const updated = await this.prisma.orm.CycleEvent.where({
      id,
      userId,
    }).updateAndCount(data);
    if (updated === 0) return null;
    return this.find(userId, id);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.CycleEvent.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }
}

function toCycleData(row: CycleEvent): CycleData {
  return {
    id: row.id,
    userId: row.userId,
    date: dateOnlyFromDb(row.date),
    type: row.type,
    flow: row.flow,
    symptoms: normalizeSymptoms(row.symptoms),
    predicted: row.predicted,
    uncertain: row.uncertain,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
