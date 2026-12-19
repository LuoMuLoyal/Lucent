import { parseDateOnly } from '../../../../common/index.js';
import { resolveLabFlag } from '../../domain/labs/labs.js';
import type { LabResultWrite } from '../../domain/labs/reports.js';

export interface ParsedRange {
  from?: Date | undefined;
  to?: Date | undefined;
}

/** Parses optional from/to date-only boundaries; reversed ranges are invalid. */
export function parseLabRange(
  from?: string,
  to?: string,
): { ok: true; range: ParsedRange } | { ok: false } {
  let fromDate: Date | undefined;
  let toDate: Date | undefined;
  if (from != null) {
    fromDate = parseDateOnly(from);
    if (Number.isNaN(fromDate.getTime())) return { ok: false };
  }
  if (to != null) {
    toDate = parseDateOnly(to);
    if (Number.isNaN(toDate.getTime())) return { ok: false };
  }
  if (fromDate != null && toDate != null && fromDate > toDate) {
    return { ok: false };
  }
  return {
    ok: true,
    range: {
      ...(fromDate == null ? {} : { from: fromDate }),
      ...(toDate == null ? {} : { to: toDate }),
    },
  };
}

export interface LabResultInput {
  name: string;
  value?: number | null | undefined;
  text?: string | null | undefined;
  unit?: string | null | undefined;
  low?: number | null | undefined;
  high?: number | null | undefined;
  rangeText?: string | null | undefined;
  flag?: 'low' | 'normal' | 'high' | 'unknown' | undefined;
  position?: number | undefined;
}

/** Fills nullable/default fields and derives the flag when not supplied. */
export function normalizeLabResults(
  inputs: readonly LabResultInput[] | undefined,
): LabResultWrite[] {
  if (inputs == null) return [];
  return inputs.map((input, index) => ({
    name: input.name,
    value: input.value ?? null,
    text: input.text ?? null,
    unit: input.unit ?? null,
    low: input.low ?? null,
    high: input.high ?? null,
    rangeText: input.rangeText ?? null,
    flag: resolveLabFlag({
      flag: input.flag,
      value: input.value,
      low: input.low,
      high: input.high,
    }),
    position: input.position ?? index,
  }));
}
