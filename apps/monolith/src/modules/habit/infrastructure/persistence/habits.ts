import { Injectable } from '@nestjs/common';
import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
} from '../../../../prisma/index.js';
import type { HabitCheckin } from '../../../../common/contracts/prisma.js';
import {
  Habits,
  type HabitCheckinData,
  type HabitCheckinListQuery,
  type HabitData,
  type HabitListQuery,
  type HabitPatch,
  type HabitWrite,
} from '../../domain/habit/events.js';

@Injectable()
export class PrismaHabits extends Habits {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(
    query: HabitListQuery,
  ): Promise<{ items: HabitData[]; total: number }> {
    const habits = this.prisma.orm.Habit.where({ userId: query.userId }).with(
      (q) => query.active !== undefined && q.where({ active: query.active }),
    );
    const [items, counted] = await Promise.all([
      habits
        .orderBy((habit) => habit.createdAt.asc())
        .limit(query.limit)
        .all(),
      habits.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return { items, total: counted.n };
  }

  async find(userId: string, id: string): Promise<HabitData | null> {
    return this.prisma.orm.Habit.where({ id, userId }).first();
  }

  async create(userId: string, input: HabitWrite): Promise<HabitData> {
    return this.prisma.orm.Habit.create({ userId, ...input });
  }

  async update(
    userId: string,
    id: string,
    patch: HabitPatch,
  ): Promise<HabitData | null> {
    const data: {
      name?: string;
      targetPerDay?: number;
      active?: boolean;
    } = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.targetPerDay !== undefined)
      data.targetPerDay = patch.targetPerDay;
    if (patch.active !== undefined) data.active = patch.active;
    const updated = await this.prisma.orm.Habit.where({
      id,
      userId,
    }).updateFirst(data);
    return updated;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.Habit.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }

  async listCheckins(
    query: HabitCheckinListQuery,
  ): Promise<{ items: HabitCheckinData[]; total: number }> {
    const from = dateOnlyToDb(query.from);
    const to = dateOnlyToDb(query.to);
    const checkins = this.prisma.orm.HabitCheckin.where((row) =>
      row.habit.some({ userId: query.userId }),
    )
      .where((row) => row.date.gte(from))
      .where((row) => row.date.lte(to));
    const [rows, counted] = await Promise.all([
      checkins
        .orderBy((row) => row.date.asc())
        .limit(query.limit)
        .all(),
      checkins.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return { items: rows.map(toCheckinData), total: counted.n };
  }

  async upsertCheckin(
    userId: string,
    habitId: string,
    date: Date,
    count: number,
  ): Promise<HabitCheckinData | null> {
    const habit = await this.prisma.orm.Habit.where({
      id: habitId,
      userId,
    })
      .select('id')
      .first();
    if (habit == null) return null;
    const day = dateOnlyToDb(date);
    if (count === 0) {
      await this.prisma.orm.HabitCheckin.where({
        habitId,
        date: day,
      }).deleteAndCount();
      const now = new Date();
      return {
        id: '',
        habitId,
        date,
        count: 0,
        createdAt: now,
        updatedAt: now,
      };
    }
    const saved = await this.prisma.orm.HabitCheckin.upsert({
      conflictOn: ['habitId', 'date'],
      create: { habitId, date: day, count },
      update: { count },
    });
    return toCheckinData(saved);
  }

  async deleteCheckin(
    userId: string,
    habitId: string,
    date: Date,
  ): Promise<boolean> {
    const habit = await this.prisma.orm.Habit.where({
      id: habitId,
      userId,
    })
      .select('id')
      .first();
    if (habit == null) return false;
    await this.prisma.orm.HabitCheckin.where({
      habitId,
      date: dateOnlyToDb(date),
    }).deleteAndCount();
    return true;
  }
}

function toCheckinData(row: HabitCheckin): HabitCheckinData {
  return {
    id: row.id,
    habitId: row.habitId,
    date: dateOnlyFromDb(row.date),
    count: row.count,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
