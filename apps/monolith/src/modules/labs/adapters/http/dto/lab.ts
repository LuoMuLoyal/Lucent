import { z } from 'zod';
import { dateOnlySchema } from '../../../../../common/validators/iso-datetime.schema.js';
import {
  LAB_FLAGS,
  LAB_MAX_LAB,
  LAB_MAX_LIMIT,
  LAB_MAX_NAME,
  LAB_MAX_NOTE,
  LAB_MAX_POSITION,
  LAB_MAX_RANGE_TEXT,
  LAB_MAX_RESULTS,
  LAB_MAX_TEXT,
  LAB_MAX_TITLE,
  LAB_MAX_TRENDS,
  LAB_MAX_TYPE,
  LAB_MAX_UNIT,
  LAB_MAX_VALUE,
} from '../../../domain/labs/labs.js';
import type {
  LabReportView,
  LabSummaryView,
  LabTrendSeries,
} from '../../../application/read_models/lab.js';

const flagSchema = z.enum(LAB_FLAGS);

const resultInputSchema = z
  .object({
    name: z.string().trim().min(1).max(LAB_MAX_NAME),
    value: z.number().min(-LAB_MAX_VALUE).max(LAB_MAX_VALUE).nullish(),
    text: z.string().trim().min(1).max(LAB_MAX_TEXT).nullish(),
    unit: z.string().trim().min(1).max(LAB_MAX_UNIT).nullish(),
    low: z.number().min(-LAB_MAX_VALUE).max(LAB_MAX_VALUE).nullish(),
    high: z.number().min(-LAB_MAX_VALUE).max(LAB_MAX_VALUE).nullish(),
    rangeText: z.string().trim().min(1).max(LAB_MAX_RANGE_TEXT).nullish(),
    flag: flagSchema.optional(),
    position: z.number().int().min(0).max(LAB_MAX_POSITION).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.value == null &&
      (value.text == null || value.text.length === 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'value or text is required',
        path: ['value'],
      });
    }
    if ((value.low == null) !== (value.high == null)) {
      ctx.addIssue({
        code: 'custom',
        message: 'low and high must be provided together',
        path: ['low'],
      });
    }
    if (value.low != null && value.high != null && value.low > value.high) {
      ctx.addIssue({
        code: 'custom',
        message: 'low must be <= high',
        path: ['low'],
      });
    }
  });

export const createLabSchema = z
  .object({
    title: z.string().trim().min(1).max(LAB_MAX_TITLE),
    type: z.string().trim().min(1).max(LAB_MAX_TYPE).nullish(),
    lab: z.string().trim().min(1).max(LAB_MAX_LAB).nullish(),
    occurredAt: dateOnlySchema(),
    note: z.string().trim().min(1).max(LAB_MAX_NOTE).nullish(),
    source: z.string().trim().min(1).max(LAB_MAX_TYPE).nullish(),
    results: z.array(resultInputSchema).max(LAB_MAX_RESULTS).optional(),
  })
  .strict();
export type CreateLabDto = z.infer<typeof createLabSchema>;

export const updateLabSchema = z
  .object({
    title: z.string().trim().min(1).max(LAB_MAX_TITLE).optional(),
    type: z.string().trim().min(1).max(LAB_MAX_TYPE).nullish(),
    lab: z.string().trim().min(1).max(LAB_MAX_LAB).nullish(),
    occurredAt: dateOnlySchema().optional(),
    note: z.string().trim().min(1).max(LAB_MAX_NOTE).nullish(),
    source: z.string().trim().min(1).max(LAB_MAX_TYPE).nullish(),
    results: z.array(resultInputSchema).max(LAB_MAX_RESULTS).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type UpdateLabDto = z.infer<typeof updateLabSchema>;

export const queryLabsSchema = z
  .object({
    from: dateOnlySchema().optional(),
    to: dateOnlySchema().optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(LAB_MAX_LIMIT)
      .describe(`Maximum reports to return (1-${String(LAB_MAX_LIMIT)}).`)
      .optional(),
  })
  .strict();
export type QueryLabsDto = z.infer<typeof queryLabsSchema>;

export const queryLabTrendsSchema = z
  .object({
    from: dateOnlySchema().optional(),
    to: dateOnlySchema().optional(),
    name: z.string().trim().min(1).max(LAB_MAX_NAME).optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(LAB_MAX_TRENDS)
      .describe(`Maximum series to return (1-${String(LAB_MAX_TRENDS)}).`)
      .optional(),
  })
  .strict();
export type QueryLabTrendsDto = z.infer<typeof queryLabTrendsSchema>;

const timestamp = z.string();

export const labResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  value: z.number().nullable(),
  text: z.string().nullable(),
  unit: z.string().nullable(),
  low: z.number().nullable(),
  high: z.number().nullable(),
  rangeText: z.string().nullable(),
  flag: flagSchema,
  position: z.number().int(),
});

export const labReportSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string().nullable(),
  lab: z.string().nullable(),
  occurredAt: z.string(),
  note: z.string().nullable(),
  source: z.string().nullable(),
  results: z.array(labResultSchema),
  createdAt: timestamp,
  updatedAt: timestamp,
}) satisfies z.ZodType<LabReportView>;
export type LabReportResponseDto = z.infer<typeof labReportSchema>;

export const labSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string().nullable(),
  lab: z.string().nullable(),
  occurredAt: z.string(),
  source: z.string().nullable(),
  resultCount: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
}) satisfies z.ZodType<LabSummaryView>;

export const labListResponseSchema = z.object({
  items: z.array(labSummarySchema),
  total: z.number().int(),
});
export type LabListResponseDto = z.infer<typeof labListResponseSchema>;

export const labTrendPointSchema = z.object({
  reportId: z.string(),
  occurredAt: z.string(),
  value: z.number(),
  flag: flagSchema,
  low: z.number().nullable(),
  high: z.number().nullable(),
  rangeText: z.string().nullable(),
  delta: z.number().nullable(),
  deltaPct: z.number().nullable(),
});

export const labTrendSeriesSchema = z.object({
  name: z.string(),
  unit: z.string().nullable(),
  points: z.array(labTrendPointSchema),
}) satisfies z.ZodType<LabTrendSeries>;

export const labTrendResponseSchema = z.object({
  series: z.array(labTrendSeriesSchema),
  total: z.number().int(),
});
export type LabTrendResponseDto = z.infer<typeof labTrendResponseSchema>;
