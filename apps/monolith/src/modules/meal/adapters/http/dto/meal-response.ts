import { z } from 'zod';
import { mealAnalysisPayloadSchema } from '../../../infrastructure/llm/schemas-meal-analysis.js';

export const mealAnalysisResponseSchema = z.object({
  recordId: z.string(),
  analysis: mealAnalysisPayloadSchema.nullable(),
});

export type MealAnalysisResponseDto = z.infer<
  typeof mealAnalysisResponseSchema
>;
