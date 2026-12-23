import { formatDateOnly } from '../../../../common/index.js';
import type { HabitCheckinData, HabitData } from '../../domain/habit/events.js';

export interface HabitView {
  id: string;
  name: string;
  targetPerDay: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HabitCheckinView {
  habitId: string;
  date: string;
  count: number;
}

export function toHabitView(data: HabitData): HabitView {
  return {
    id: data.id,
    name: data.name,
    targetPerDay: data.targetPerDay,
    active: data.active,
    createdAt: data.createdAt.toISOString(),
    updatedAt: data.updatedAt.toISOString(),
  };
}

export function toHabitCheckinView(data: HabitCheckinData): HabitCheckinView {
  return {
    habitId: data.habitId,
    date: formatDateOnly(data.date),
    count: data.count,
  };
}
