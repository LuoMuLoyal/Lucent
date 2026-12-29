import { z } from 'zod';
import { EventOutcome } from '../../../../../common/contracts/prisma.js';

/**
 * Request schema for `PUT /events/:id/check-ins/:date`.
 *
 * Replaces the former class-validator DTO (`@IsEnum` on a required field);
 * the global `forbidNonWhitelisted` posture is preserved with `.strict()`.
 */
export const upsertEventCheckInSchema = z
  .object({
    outcome: z
      .enum(EventOutcome)
      .describe('User-confirmed outcome for the requested calendar date.'),
  })
  .strict();

/** Strongly typed check-in body of `PUT /events/:id/check-ins/:date`. */
export type UpsertEventCheckInDto = z.infer<typeof upsertEventCheckInSchema>;
