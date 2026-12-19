import { formatDateOnly } from '../../../../common/index.js';
import type { CycleType } from '../../domain/cycle/cycle.js';
import type { CycleData } from '../../domain/cycle/events.js';

export interface CycleView {
  id: string;
  date: string;
  type: CycleType;
  flow: string | null;
  symptoms: string[];
  predicted: boolean;
  uncertain: boolean;
  createdAt: string;
  updatedAt: string;
}

export function toCycleView(data: CycleData): CycleView {
  return {
    id: data.id,
    date: formatDateOnly(data.date),
    type: data.type,
    flow: data.flow,
    symptoms: data.symptoms,
    predicted: data.predicted,
    uncertain: data.uncertain,
    createdAt: data.createdAt.toISOString(),
    updatedAt: data.updatedAt.toISOString(),
  };
}
