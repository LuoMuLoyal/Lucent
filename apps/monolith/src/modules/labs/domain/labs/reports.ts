import type {
  LabFlag,
  LabReportData,
  LabReportSummary,
  LabResultData,
  LabResultFact,
} from './labs.js';

export interface LabResultWrite {
  name: string;
  value: number | null;
  text: string | null;
  unit: string | null;
  low: number | null;
  high: number | null;
  rangeText: string | null;
  flag: LabFlag;
  position: number;
}

export interface LabReportWrite {
  title: string;
  type: string | null;
  lab: string | null;
  occurredAt: Date;
  note: string | null;
  source: string | null;
  results: LabResultWrite[];
}

export interface LabReportPatch {
  title?: string | undefined;
  type?: string | null | undefined;
  lab?: string | null | undefined;
  occurredAt?: Date | undefined;
  note?: string | null | undefined;
  source?: string | null | undefined;
}

export interface LabListQuery {
  userId: string;
  from?: Date | undefined;
  to?: Date | undefined;
  limit: number;
}

export interface LabListResult {
  items: LabReportSummary[];
  total: number;
}

export interface LabTrendQuery {
  userId: string;
  from?: Date | undefined;
  to?: Date | undefined;
  name?: string | undefined;
}

export abstract class Labs {
  abstract list(query: LabListQuery): Promise<LabListResult>;
  abstract find(userId: string, id: string): Promise<LabReportData | null>;
  abstract create(
    userId: string,
    input: LabReportWrite,
  ): Promise<LabReportData>;
  /**
   * Updates report metadata and, when `results` is defined, replaces all
   * results atomically. Returns null when the report is missing/foreign.
   */
  abstract update(
    userId: string,
    id: string,
    patch: LabReportPatch,
    results?: LabResultWrite[],
  ): Promise<LabReportData | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
  abstract listResultFacts(query: LabTrendQuery): Promise<LabResultFact[]>;
}

export type { LabReportData, LabReportSummary, LabResultData, LabResultFact };
