import { z } from 'zod';
import { dateOnlySchema } from '../../../../../common/validators/iso-datetime.schema.js';
import {
  TRAIL_MAX_ALTITUDE_M,
  TRAIL_MAX_LAT,
  TRAIL_MAX_LNG,
  TRAIL_MAX_POINTS,
  TRAIL_MAX_SPEED_MPS,
  TRAIL_MIN_ALTITUDE_M,
  TRAIL_MIN_LAT,
  TRAIL_MIN_LNG,
  TRAIL_MIN_SPEED_MPS,
} from '../../../domain/trail/trail.js';
import { TRAIL_MAX_LIST_LIMIT } from '../../../domain/trail/trails.js';

const UTC_OR_OFFSET_DATETIME_PREFIX = /^(?:19|20)\d\d-/;

/**
 * Standard Schema (zod 4) for one trail point in `PUT /trails/:recordId`.
 * Coordinate/altitude/speed bounds mirror the domain validator; unknown keys
 * are rejected (`.strict()`), as are unknown top-level fields.
 */
export const trailPointInputSchema = z
  .object({
    lat: z
      .number()
      .min(TRAIL_MIN_LAT)
      .max(TRAIL_MAX_LAT)
      .describe('Latitude in decimal degrees (-90 to 90).')
      .meta({ example: 39.9042 }),
    lng: z
      .number()
      .min(TRAIL_MIN_LNG)
      .max(TRAIL_MAX_LNG)
      .describe('Longitude in decimal degrees (-180 to 180).')
      .meta({ example: 116.4074 }),
    timestamp: z
      .string()
      .refine(
        (value) =>
          UTC_OR_OFFSET_DATETIME_PREFIX.test(value) &&
          !Number.isNaN(Date.parse(value)) &&
          /(?:Z|[+-]\d{2}:\d{2})$/.test(value),
        { message: 'timestamp must be an ISO 8601 datetime with a timezone' },
      )
      .describe('Point timestamp (ISO 8601 with UTC offset).')
      .meta({ example: '2026-06-04T08:00:00.000Z' }),
    altitudeM: z
      .number()
      .min(TRAIL_MIN_ALTITUDE_M)
      .max(TRAIL_MAX_ALTITUDE_M)
      .describe('Optional altitude in meters.')
      .meta({ example: 45.2 })
      .nullish(),
    speedMps: z
      .number()
      .min(TRAIL_MIN_SPEED_MPS)
      .max(TRAIL_MAX_SPEED_MPS)
      .describe('Optional speed in meters per second.')
      .meta({ example: 2.8 })
      .nullish(),
  })
  .strict();

/** Strongly typed trail point input. */
export type TrailPointInputDto = z.infer<typeof trailPointInputSchema>;

/** Standard Schema (zod 4) for `PUT /trails/:recordId` (replace trail). */
export const saveTrailSchema = z
  .object({
    points: z
      .array(trailPointInputSchema)
      .min(1)
      .max(TRAIL_MAX_POINTS)
      .describe(
        `Ordered trail points (1-${String(TRAIL_MAX_POINTS)}), non-decreasing timestamps.`,
      ),
  })
  .strict();

/** Strongly typed body of `PUT /trails/:recordId`. */
export type SaveTrailDto = z.infer<typeof saveTrailSchema>;

/** Standard Schema (zod 4) for one stored trail point in responses. */
export const trailPointSchema = z.object({
  lat: z
    .number()
    .describe('Latitude in decimal degrees.')
    .meta({ example: 39.9042 }),
  lng: z
    .number()
    .describe('Longitude in decimal degrees.')
    .meta({ example: 116.4074 }),
  timestamp: z.string().describe('Point timestamp (ISO 8601).'),
  altitudeM: z.number().describe('Altitude in meters.').nullable(),
  speedMps: z.number().describe('Speed in meters per second.').nullable(),
});

/** Strongly typed stored trail point. */
export type TrailPointDto = z.infer<typeof trailPointSchema>;

/** Standard Schema (zod 4) for `GET/PUT /trails/:recordId` responses. */
export const trailResponseSchema = z.object({
  recordId: z.string().describe('Owning activity record id.'),
  points: z.array(trailPointSchema),
  pointCount: z.number().int().describe('Number of points in the trail.'),
  startedAt: z
    .string()
    .describe('First point timestamp (ISO 8601).')
    .nullable(),
  endedAt: z.string().describe('Last point timestamp (ISO 8601).').nullable(),
  createdAt: z.string().describe('Created at (ISO 8601).'),
  updatedAt: z.string().describe('Updated at (ISO 8601).'),
});

/** Strongly typed trail response. */
export type TrailResponseDto = z.infer<typeof trailResponseSchema>;

/** Standard Schema (zod 4) for one item of `GET /trails`. */
export const trailSummarySchema = z.object({
  recordId: z.string().describe('Owning activity record id.'),
  occurredAt: z.string().describe('Activity record date in YYYY-MM-DD format.'),
  pointCount: z.number().int().describe('Number of points in the trail.'),
  startedAt: z
    .string()
    .describe('First point timestamp (ISO 8601).')
    .nullable(),
  endedAt: z.string().describe('Last point timestamp (ISO 8601).').nullable(),
  updatedAt: z.string().describe('Updated at (ISO 8601).'),
});

/** Strongly typed trail summary item. */
export type TrailSummaryDto = z.infer<typeof trailSummarySchema>;

/** Standard Schema (zod 4) for `GET /trails` (date range list). */
export const trailListResponseSchema = z.object({
  items: z.array(trailSummarySchema),
  total: z
    .number()
    .int()
    .describe('Total matching trails before the limit is applied.'),
});

/** Strongly typed trail list response. */
export type TrailListResponseDto = z.infer<typeof trailListResponseSchema>;

/** Standard Schema (zod 4) for `GET /trails` query parameters. */
export const queryTrailsSchema = z
  .object({
    from: dateOnlySchema()
      .describe('Inclusive start date (YYYY-MM-DD) of activity records.')
      .meta({ example: '2026-06-01' }),
    to: dateOnlySchema()
      .describe('Inclusive end date (YYYY-MM-DD) of activity records.')
      .meta({ example: '2026-06-30' }),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(TRAIL_MAX_LIST_LIMIT)
      .describe(`Maximum trails to return (1-${String(TRAIL_MAX_LIST_LIMIT)}).`)
      .meta({ example: 20 })
      .optional(),
  })
  .strict();

/** Strongly typed query of `GET /trails`. */
export type QueryTrailsDto = z.infer<typeof queryTrailsSchema>;
