import type { TaperPhase } from './meds.js';

export interface StockData {
  medId: string;
  stock: number | null;
  total: number | null;
  refillAt: Date | null;
  updatedAt: Date;
}

export interface TaperData {
  medId: string;
  startsOn: Date;
  phases: TaperPhase[];
  updatedAt: Date;
}

export interface StockWrite {
  stock: number;
  total: number | null;
  refillAt: Date | null;
}

export interface TaperWrite {
  startsOn: Date;
  phases: TaperPhase[];
}

export abstract class Meds {
  abstract listStock(userId: string): Promise<StockData[]>;
  abstract saveStock(
    userId: string,
    medId: string,
    input: StockWrite,
  ): Promise<StockData>;
  abstract deleteStock(userId: string, medId: string): Promise<void>;
  abstract findTaper(userId: string, medId: string): Promise<TaperData | null>;
  abstract saveTaper(
    userId: string,
    medId: string,
    input: TaperWrite,
  ): Promise<TaperData>;
  abstract deleteTaper(userId: string, medId: string): Promise<void>;
}
