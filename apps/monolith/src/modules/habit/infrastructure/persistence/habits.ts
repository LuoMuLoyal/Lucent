import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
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
    const where: Prisma.HabitWhereInput = {
      userId: query.userId,
      ...(query.active === undefined ? {} : { active: query.active }),
    };
    const [items, total] = await Promise.all([
      this.prisma.habit.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }],
        take: query.limit,
      }),
      this.prisma.habit.count({ where }),
    ]);
    return { items, total };
  }

  async find(userId: string, id: string): Promise<HabitData | null> {
    return this.prisma.habit.findFirst({ where: { id, userId } });
  }

  async create(userId: string, input: HabitWrite): Promise<HabitData> {
    return this.prisma.habit.create({ data: { userId, ...input } });
  }

  async update(
    userId: string,
    id: string,
    patch: HabitPatch,
  ): Promise<HabitData | null> {
    const data: Prisma.HabitUpdateManyMutationInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.targetPerDay !== undefined)
      data.targetPerDay = patch.targetPerDay;
    if (patch.active !== undefined) data.active = patch.active;
    const { count } = await this.prisma.habit.updateMany({
      where: { id, userId },
      data,
    });
    if (count === 0) return null;
    return this.find(userId, id);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.habit.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }

  async listCheckins(
    query: HabitCheckinListQuery,
  ): Promise<{ items: HabitCheckinData[]; total: number }> {
    const where: Prisma.HabitCheckinWhereInput = {
      date: { gte: query.from, lte: query.to },
      habit: { userId: query.userId },
    };
    const [items, total] = await Promise.all([
      this.prisma.habitCheckin.findMany({
        where,
        orderBy: [{ date: 'asc' }],
        take: query.limit,
      }),
      this.prisma.habitCheckin.count({ where }),
    ]);
    return { items, total };
  }

  async upsertCheckin(
    userId: string,
    habitId: string,
    date: Date,
    count: number,
  ): Promise<HabitCheckinData | null> {
    const habit = await this.prisma.habit.findFirst({
      where: { id: habitId, userId },
      select: { id: true },
    });
    if (habit == null) return null;
    if (count === 0) {
      await this.prisma.habitCheckin.deleteMany({
        where: { habitId, date },
      });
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
    return this.prisma.habitCheckin.upsert({
      where: { habitId_date: { habitId, date } },
      create: { habitId, date, count },
      update: { count },
    });
  }

  async deleteCheckin(
    userId: string,
    habitId: string,
    date: Date,
  ): Promise<boolean> {
    const habit = await this.prisma.habit.findFirst({
      where: { id: habitId, userId },
      select: { id: true },
    });
    if (habit == null) return false;
    await this.prisma.habitCheckin.deleteMany({
      where: { habitId, date },
    });
    return true;
  }
}
