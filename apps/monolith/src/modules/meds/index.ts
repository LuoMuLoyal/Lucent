export {
  MEDS_MAX_DOSE,
  MEDS_MAX_PHASE_DAYS,
  MEDS_MAX_PHASES,
  MEDS_MAX_STOCK,
  MEDS_MAX_TOTAL,
  MEDS_MAX_UNIT_LENGTH,
  buildDoseHistory,
  normalizeTaperPhase,
  parseMonthRange,
  parseTaperPhases,
  toDatedPhases,
} from './domain/meds/meds.js';
export type {
  DatedTaperPhase,
  DoseHistory,
  DoseHistoryDay,
  DoseHistoryFact,
  DoseHistoryTotals,
  TaperPhase,
} from './domain/meds/meds.js';
export type {
  SaveStockDto,
  SaveTaperDto,
  QueryDoseHistoryDto,
  StockItemDto,
  StockListResponseDto,
  TaperResponseDto,
  DoseHistoryResponseDto,
} from './adapters/http/dto/meds.js';
