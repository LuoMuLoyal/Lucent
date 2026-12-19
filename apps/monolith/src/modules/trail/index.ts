export type {
  QueryTrailsDto,
  SaveTrailDto,
  TrailListResponseDto,
  TrailPointDto,
  TrailPointInputDto,
  TrailResponseDto,
  TrailSummaryDto,
} from './adapters/http/dto/trail.js';
export {
  TRAIL_MAX_POINTS,
  normalizeTrailPoints,
  type TrailPoint,
  type TrailPointInput,
} from './domain/trail/trail.js';
export {
  TRAIL_DEFAULT_LIST_LIMIT,
  TRAIL_MAX_LIST_LIMIT,
  type TrailSummary,
} from './domain/trail/trails.js';
