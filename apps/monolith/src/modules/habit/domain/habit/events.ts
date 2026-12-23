export interface HabitData {
  id: string;
  userId: string;
  name: string;
  targetPerDay: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface HabitWrite {
  name: string;
  targetPerDay: number;
  active: boolean;
}

export interface HabitPatch {
  name?: string | undefined;
  targetPerDay?: number | undefined;
  active?: boolean | undefined;
}

export interface HabitCheckinData {
  id: string;
  habitId: string;
  date: Date;
  count: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface HabitListQuery {
  userId: string;
  active?: boolean | undefined;
  limit: number;
}

export interface HabitCheckinListQuery {
  userId: string;
  from: Date;
  to: Date;
  limit: number;
}

export abstract class Habits {
  abstract list(
    query: HabitListQuery,
  ): Promise<{ items: HabitData[]; total: number }>;
  abstract find(userId: string, id: string): Promise<HabitData | null>;
  abstract create(userId: string, input: HabitWrite): Promise<HabitData>;
  abstract update(
    userId: string,
    id: string,
    patch: HabitPatch,
  ): Promise<HabitData | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
  abstract listCheckins(
    query: HabitCheckinListQuery,
  ): Promise<{ items: HabitCheckinData[]; total: number }>;
  abstract upsertCheckin(
    userId: string,
    habitId: string,
    date: Date,
    count: number,
  ): Promise<HabitCheckinData | null>;
  abstract deleteCheckin(
    userId: string,
    habitId: string,
    date: Date,
  ): Promise<boolean>;
}
