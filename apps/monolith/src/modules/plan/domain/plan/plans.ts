/** Meal plan storage port. Every query is scoped by `userId`. */
export interface PlanData {
  id: string;
  userId: string;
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
  createdAt: Date;
  updatedAt: Date;
}

export interface PlanWrite {
  title: string;
  goal: string | null;
  subtitle: string | null;
  calories: number;
  days: number;
  mealsPerDay: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  tags: string[] | null;
  difficulty: string | null;
  active: boolean;
  day: number;
}

export interface PlanPatch {
  title?: string | undefined;
  goal?: string | null | undefined;
  subtitle?: string | null | undefined;
  calories?: number | undefined;
  days?: number | undefined;
  mealsPerDay?: number | undefined;
  proteinG?: number | null | undefined;
  carbsG?: number | null | undefined;
  fatG?: number | null | undefined;
  tags?: string[] | null | undefined;
  difficulty?: string | null | undefined;
  active?: boolean | undefined;
  day?: number | undefined;
}

export interface PlanListQuery {
  userId: string;
  active?: boolean | undefined;
  limit: number;
}

export interface PlanListResult {
  items: PlanData[];
  total: number;
}

export abstract class Plans {
  abstract list(query: PlanListQuery): Promise<PlanListResult>;
  abstract find(userId: string, id: string): Promise<PlanData | null>;
  abstract create(userId: string, input: PlanWrite): Promise<PlanData>;
  /** Returns null when the plan does not exist or belongs to another user. */
  abstract update(
    userId: string,
    id: string,
    patch: PlanPatch,
  ): Promise<PlanData | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
}
