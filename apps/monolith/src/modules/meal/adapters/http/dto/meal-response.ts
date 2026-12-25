import { z } from 'zod';
import { mealAnalysisPayloadSchema } from '../../../infrastructure/llm/schemas-meal-analysis.js';

/** HTTP 出站把 version 写成 number，避免 OpenAPI 数字枚举让 Dart 生成器产出非法代码。 */
export const mealAnalysisHttpPayloadSchema = mealAnalysisPayloadSchema.extend({
  version: z.number().int(),
});

export const mealAnalysisResponseSchema = z.object({
  recordId: z.string(),
  analysis: mealAnalysisHttpPayloadSchema.nullable(),
});

export type MealAnalysisResponseDto = z.infer<
  typeof mealAnalysisResponseSchema
>;
