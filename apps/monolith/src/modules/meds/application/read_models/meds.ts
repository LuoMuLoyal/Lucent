import { formatDateOnly } from '../../../../common/index.js';
import { toDatedPhases, type DoseHistory } from '../../domain/meds/meds.js';
import type { StockData, TaperData } from '../../domain/meds/med-store.js';

export interface StockView {
  medId: string;
  name: string;
  strength: string | null;
  stock: number | null;
  total: number | null;
  refillAt: string | null;
  updatedAt: string | null;
}

export interface TaperPhaseView {
  dose: number;
  unit: string;
  days: number | null;
  startDate: string | null;
  endDate: string | null;
}

export interface TaperView {
  medId: string;
  startDate: string | null;
  phases: TaperPhaseView[];
}

export function toStockView(
  med: { id: string; name: string; strength: string | null },
  data: StockData | undefined,
): StockView {
  return {
    medId: med.id,
    name: med.name,
    strength: med.strength,
    stock: data?.stock ?? null,
    total: data?.total ?? null,
    refillAt: data?.refillAt == null ? null : formatDateOnly(data.refillAt),
    updatedAt: data?.updatedAt.toISOString() ?? null,
  };
}

export function toTaperView(data: TaperData): TaperView {
  return {
    medId: data.medId,
    startDate: formatDateOnly(data.startsOn),
    phases: toDatedPhases(data.startsOn, data.phases).map((phase) => ({
      dose: phase.dose,
      unit: phase.unit,
      days: phase.days,
      startDate: phase.startsOn == null ? null : formatDateOnly(phase.startsOn),
      endDate: phase.endsOn == null ? null : formatDateOnly(phase.endsOn),
    })),
  };
}

export type { DoseHistory };
