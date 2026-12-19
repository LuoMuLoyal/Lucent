import type { CycleType } from './cycle.js';

export interface CycleData {
  id: string;
  userId: string;
  date: Date;
  type: CycleType;
  flow: string | null;
  symptoms: string[];
  predicted: boolean;
  uncertain: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CycleWrite {
  date: Date;
  type: CycleType;
  flow: string | null;
  symptoms: string[];
  predicted: boolean;
  uncertain: boolean;
}

export interface CyclePatch {
  date?: Date | undefined;
  type?: CycleType | undefined;
  flow?: string | null | undefined;
  symptoms?: string[] | undefined;
  predicted?: boolean | undefined;
  uncertain?: boolean | undefined;
}

export interface CycleListQuery {
  userId: string;
  from: Date;
  to: Date;
  limit: number;
}

export interface CycleListResult {
  items: CycleData[];
  total: number;
}

export abstract class Cycles {
  abstract list(query: CycleListQuery): Promise<CycleListResult>;
  abstract find(userId: string, id: string): Promise<CycleData | null>;
  abstract create(userId: string, input: CycleWrite): Promise<CycleData>;
  abstract update(
    userId: string,
    id: string,
    patch: CyclePatch,
  ): Promise<CycleData | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
}
