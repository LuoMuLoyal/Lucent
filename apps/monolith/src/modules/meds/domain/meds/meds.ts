/**
 * Medication stock, taper plan and dose-history pure rules.
 *
 * Taper phases are stored as compact JSONB (`[{dose, unit, days}]`) and
 * dated ranges are derived from the plan's start date. Malformed legacy rows
 * degrade to an empty phase list; no missing value is synthesized.
 */

export const MEDS_MAX_PHASES = 20;
export const MEDS_MAX_DOSE = 10_000;
export const MEDS_MAX_UNIT_LENGTH = 16;
export const MEDS_MAX_PHASE_DAYS = 365;
export const MEDS_MAX_STOCK = 100_000;
export const MEDS_MAX_TOTAL = 100_000;

const DATE_ONLY_LENGTH = 10;
const MS_PER_DAY = 86_400_000;

export interface TaperPhase {
  dose: number;
  unit: string;
  /** Duration in days; null means ongoing/unspecified. */
  days: number | null;
}

export interface DatedTaperPhase extends TaperPhase {
  startsOn: Date | null;
  endsOn: Date | null;
}

export interface DoseHistoryDay {
  date: string;
  taken: number;
  skipped: number;
  missed: number;
  planned: number;
}

export interface DoseHistoryTotals {
  taken: number;
  skipped: number;
  missed: number;
  planned: number;
}

export interface DoseHistory {
  month: string;
  days: DoseHistoryDay[];
  totals: DoseHistoryTotals;
  adherence: number | null;
}

export interface DoseHistoryFact {
  scheduledFor: Date;
  status: string;
}

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, DATE_ONLY_LENGTH);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

/** Validates one taper phase; returns null when invalid. */
export function normalizeTaperPhase(raw: unknown): TaperPhase | null {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const dose = record['dose'];
  const unitRaw = record['unit'];
  const daysRaw = record['days'];
  if (
    typeof dose !== 'number' ||
    !Number.isFinite(dose) ||
    dose <= 0 ||
    dose > MEDS_MAX_DOSE
  ) {
    return null;
  }
  if (typeof unitRaw !== 'string') return null;
  const unit = unitRaw.trim();
  if (unit.length === 0 || unit.length > MEDS_MAX_UNIT_LENGTH) return null;
  let days: number | null = null;
  if (daysRaw !== undefined && daysRaw !== null) {
    if (
      typeof daysRaw !== 'number' ||
      !Number.isInteger(daysRaw) ||
      daysRaw < 1 ||
      daysRaw > MEDS_MAX_PHASE_DAYS
    ) {
      return null;
    }
    days = daysRaw;
  }
  return { dose, unit, days };
}

/** Parses stored JSONB phases; malformed entries/strings yield []. */
export function parseTaperPhases(raw: unknown): TaperPhase[] {
  if (!Array.isArray(raw)) return [];
  const phases: TaperPhase[] = [];
  for (const item of raw) {
    const phase = normalizeTaperPhase(item);
    if (phase == null) return [];
    phases.push(phase);
  }
  return phases;
}

/** Computes date ranges for taper phases from the plan start date. */
export function toDatedPhases(
  startsOn: Date | null,
  phases: readonly TaperPhase[],
): DatedTaperPhase[] {
  const result: DatedTaperPhase[] = [];
  let cursor = startsOn == null ? null : new Date(startsOn.getTime());
  for (const phase of phases) {
    const phaseStart = cursor;
    const phaseEnd =
      phaseStart != null && phase.days != null
        ? addDays(phaseStart, phase.days - 1)
        : null;
    result.push({
      dose: phase.dose,
      unit: phase.unit,
      days: phase.days,
      startsOn: phaseStart,
      endsOn: phaseEnd,
    });
    if (phaseStart != null && phase.days != null) {
      cursor = addDays(phaseStart, phase.days);
    } else if (phaseStart != null) {
      cursor = null;
    }
  }
  return result;
}

/** Parses a `YYYY-MM` month into an inclusive UTC date range. */
export function parseMonthRange(
  month: string,
): { start: Date; end: Date } | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (match == null) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end };
}

/** Groups dose-log facts for a month by day; absent days are omitted. */
export function buildDoseHistory(
  month: string,
  facts: readonly DoseHistoryFact[],
): DoseHistory {
  const byDate = new Map<string, DoseHistoryTotals>();
  const totals: DoseHistoryTotals = {
    taken: 0,
    skipped: 0,
    missed: 0,
    planned: 0,
  };
  for (const fact of facts) {
    const key = formatDateOnly(fact.scheduledFor);
    const counts =
      byDate.get(key) ??
      (() => {
        const created: DoseHistoryTotals = {
          taken: 0,
          skipped: 0,
          missed: 0,
          planned: 0,
        };
        byDate.set(key, created);
        return created;
      })();
    switch (fact.status) {
      case 'taken':
        counts.taken += 1;
        totals.taken += 1;
        break;
      case 'skipped':
        counts.skipped += 1;
        totals.skipped += 1;
        break;
      case 'missed':
        counts.missed += 1;
        totals.missed += 1;
        break;
      case 'planned':
        counts.planned += 1;
        totals.planned += 1;
        break;
      default:
        break;
    }
  }
  const days: DoseHistoryDay[] = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, counts]) => ({ date, ...counts }));
  const due = totals.taken + totals.skipped + totals.missed;
  return {
    month,
    days,
    totals,
    adherence: due === 0 ? null : totals.taken / due,
  };
}
