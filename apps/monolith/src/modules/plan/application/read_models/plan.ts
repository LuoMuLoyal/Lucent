import type { PlanData } from '../../domain/plan/plans.js';

export interface PlanView {
  id: string;
  title: string;
  goal: string | null;
  subtitle: string | null;
  calories: number;
  days: number;
  mealsPerDay: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  tags: string[];
  difficulty: string | null;
  active: boolean;
  day: number;
  createdAt: string;
  updatedAt: string;
}

export function toPlanView(data: PlanData): PlanView {
  return {
    id: data.id,
    title: data.title,
    goal: data.goal,
    subtitle: data.subtitle,
    calories: data.calories,
    days: data.days,
    mealsPerDay: data.mealsPerDay,
    proteinG: data.proteinG,
    carbsG: data.carbsG,
    fatG: data.fatG,
    tags: data.tags,
    difficulty: data.difficulty,
    active: data.active,
    day: data.day,
    createdAt: data.createdAt.toISOString(),
    updatedAt: data.updatedAt.toISOString(),
  };
}
