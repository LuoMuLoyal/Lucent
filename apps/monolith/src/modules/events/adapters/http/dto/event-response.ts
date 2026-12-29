import { z } from 'zod';

import {
  EventKind,
  EventOutcome,
  EventStatus,
} from '../../../../../common/contracts/prisma.js';

/**
 * Standard Schema (zod 4) for one user-confirmed daily check-in of a health
 * event (nested in event responses).
 *
 * Replaces the former `@ApiProperty` response class
 * `EventCheckInResponseDto`.
 */
export const eventCheckInResponseSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  date: z.string().describe('Calendar date in YYYY-MM-DD format.'),
  outcome: z.enum(EventOutcome),
  createdAt: z.string().describe('Creation time in ISO 8601 format.'),
  updatedAt: z.string().describe('Last update time in ISO 8601 format.'),
});

/** Strongly typed daily check-in nested in health-event responses. */
export type EventCheckInResponseDto = z.infer<
  typeof eventCheckInResponseSchema
>;

/**
 * Standard Schema (zod 4) for the check-in coverage block nested in health
 * event responses.
 *
 * Replaces the former `@ApiProperty` response class `EventCoverageDto`.
 */
export const eventCoverageSchema = z.object({
  checkInCount: z
    .number()
    .int()
    .describe('Number of user-confirmed daily check-ins.'),
  firstCheckInDate: z
    .string()
    .describe('First check-in calendar date, or null when none exists.')
    .nullable(),
  lastCheckInDate: z
    .string()
    .describe('Last check-in calendar date, or null when none exists.')
    .nullable(),
});

/** Strongly typed check-in coverage block of health-event responses. */
export type EventCoverageDto = z.infer<typeof eventCoverageSchema>;

/**
 * Standard Schema (zod 4) for one health-event read item — the wire shape of
 * the health-event detail/active/list payloads.
 *
 * Replaces the former `@ApiProperty` response class `EventItemDto`. The
 * controller mapper always emits every key; nullable columns surface as an
 * explicit `null` and `checkIn` is `null` while no check-in exists.
 */
export const eventItemSchema = z.object({
  kind: z.enum(EventKind),
  id: z.string(),
  title: z.string(),
  status: z.enum(EventStatus),
  startedAt: z.string().describe('Start time in ISO 8601 format.'),
  endedAt: z
    .string()
    .describe('End time in ISO 8601 format, or null while active.')
    .nullable(),
  outcome: z.enum(EventOutcome).nullable(),
  reasonRecordId: z.string().nullable(),
  currentMedicineIds: z.array(z.string()),
  checkIn: eventCheckInResponseSchema.nullable(),
  coverage: eventCoverageSchema,
});

/** Strongly typed health-event read item returned by event endpoints. */
export type EventItemDto = z.infer<typeof eventItemSchema>;

/**
 * Standard Schema (zod 4) for the `GET /events` list payload.
 *
 * Replaces the former `@ApiProperty` data class `EventListDataDto`.
 */
export const eventListDataSchema = z.object({
  items: z.array(eventItemSchema),
  total: z.number().int(),
});

/** Strongly typed health-event list payload of `GET /events`. */
export type EventListDataDto = z.infer<typeof eventListDataSchema>;

/**
 * Standard Schema (zod 4) for the health-event responses whose body is one
 * event item (`POST /events`, `GET/PUT /events/:id...`).
 *
 * Replaces the former response class `EventResponseDto` (which extended
 * `EventItemDto` without adding fields).
 */
export const eventResponseSchema = eventItemSchema;

/** Strongly typed single-event response body of the event endpoints. */
export type EventResponseDto = z.infer<typeof eventResponseSchema>;

/**
 * Standard Schema (zod 4) for `GET /events/active` (200): one event
 * item, or `null` when the user has no active event.
 *
 * Replaces the former response class `EventNullableResponseDto`.
 */
export const eventNullableResponseSchema = eventItemSchema.nullable();

/** Strongly typed response body of `GET /events/active`. */
export type EventNullableResponseDto = z.infer<
  typeof eventNullableResponseSchema
>;

/**
 * Standard Schema (zod 4) for `GET /events` (200).
 *
 * Replaces the former response class `EventListResponseDto` (which
 * extended `EventListDataDto` without adding fields).
 */
export const eventListResponseSchema = eventListDataSchema;

/** Strongly typed response body of `GET /events`. */
export type EventListResponseDto = z.infer<typeof eventListResponseSchema>;
