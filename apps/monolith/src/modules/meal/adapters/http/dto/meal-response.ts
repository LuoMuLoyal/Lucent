import { z } from 'zod';
import {
  MEAL_ANALYSIS_FACET_LEVELS,
  mealAnalysisPayloadSchema,
} from '../../../infrastructure/llm/schemas-meal-analysis.js';

const mealAnalysisHttpFacetLevelSchema = z.enum(MEAL_ANALYSIS_FACET_LEVELS);

/**
 * HTTP 出站把 facets 写成封闭对象，避免 OpenAPI additionalProperties
 * 枚举让 Dart 生成器产出非法代码。键与内部 `MEAL_ANALYSIS_ITEM_KINDS` 对齐。
 */
export const mealAnalysisHttpFacetsSchema = z.object({
  carb: mealAnalysisHttpFacetLevelSchema.optional(),
  fat: mealAnalysisHttpFacetLevelSchema.optional(),
  protein: mealAnalysisHttpFacetLevelSchema.optional(),
  vegetable: mealAnalysisHttpFacetLevelSchema.optional(),
  fruit: mealAnalysisHttpFacetLevelSchema.optional(),
  fried: mealAnalysisHttpFacetLevelSchema.optional(),
  sugar: mealAnalysisHttpFacetLevelSchema.optional(),
  sodium: mealAnalysisHttpFacetLevelSchema.optional(),
  portion: mealAnalysisHttpFacetLevelSchema.optional(),
  balance: mealAnalysisHttpFacetLevelSchema.optional(),
  other: mealAnalysisHttpFacetLevelSchema.optional(),
});

/** HTTP 出站把 version 写成 number，避免 OpenAPI 数字枚举让 Dart 生成器产出非法代码。 */
export const mealAnalysisHttpPayloadSchema = mealAnalysisPayloadSchema.extend({
  version: z.number().int(),
  facets: mealAnalysisHttpFacetsSchema,
});

export const mealAnalysisResponseSchema = z.object({
  recordId: z.string(),
  analysis: mealAnalysisHttpPayloadSchema.nullable(),
});

export type MealAnalysisResponseDto = z.infer<
  typeof mealAnalysisResponseSchema
>;
