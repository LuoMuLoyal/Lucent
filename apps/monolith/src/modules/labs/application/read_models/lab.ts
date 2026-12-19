import { formatDateOnly } from '../../../../common/index.js';
import type {
  LabFlag,
  LabReportData,
  LabReportSummary,
  LabResultData,
  LabTrendPoint,
  LabTrendSeries,
} from '../../domain/labs/labs.js';

export interface LabResultView {
  id: string;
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

export interface LabSummaryView {
  id: string;
  title: string;
  type: string | null;
  lab: string | null;
  occurredAt: string;
  source: string | null;
  resultCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LabReportView {
  id: string;
  title: string;
  type: string | null;
  lab: string | null;
  occurredAt: string;
  note: string | null;
  source: string | null;
  results: LabResultView[];
  createdAt: string;
  updatedAt: string;
}

export function toLabResultView(data: LabResultData): LabResultView {
  return {
    id: data.id,
    name: data.name,
    value: data.value,
    text: data.text,
    unit: data.unit,
    low: data.low,
    high: data.high,
    rangeText: data.rangeText,
    flag: data.flag,
    position: data.position,
  };
}

export function toLabSummaryView(summary: LabReportSummary): LabSummaryView {
  return {
    id: summary.id,
    title: summary.title,
    type: summary.type,
    lab: summary.lab,
    occurredAt: formatDateOnly(summary.occurredAt),
    source: summary.source,
    resultCount: summary.resultCount,
    createdAt: summary.createdAt.toISOString(),
    updatedAt: summary.updatedAt.toISOString(),
  };
}

export function toLabReportView(data: LabReportData): LabReportView {
  return {
    id: data.id,
    title: data.title,
    type: data.type,
    lab: data.lab,
    occurredAt: formatDateOnly(data.occurredAt),
    note: data.note,
    source: data.source,
    results: data.results.map(toLabResultView),
    createdAt: data.createdAt.toISOString(),
    updatedAt: data.updatedAt.toISOString(),
  };
}

export { type LabTrendPoint, type LabTrendSeries };
