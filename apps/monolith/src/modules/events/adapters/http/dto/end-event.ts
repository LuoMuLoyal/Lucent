import { z } from 'zod';
import { EventOutcome } from '../../../../../common/contracts/prisma.js';

/**
 * Request schema for `POST /events/:id/end`.
 *
 * Replaces the former class-validator DTO (`@IsEnum` on a required field);
 * the global `forbidNonWhitelisted` posture is preserved with `.strict()`.
 */
export const endEventSchema = z
  .object({
    outcome: z
      .enum(EventOutcome)
      .describe('User-confirmed outcome when ending the event.'),
  })
  .strict();

/** Strongly typed end body of `POST /events/:id/end`. */
export type EndEventDto = z.infer<typeof endEventSchema>;
