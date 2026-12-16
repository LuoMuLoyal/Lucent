import { z } from 'zod';

/**
 * Standard Schema (zod 4) for the authenticated user's notification
 * preferences resource (`GET`/`PATCH /notification`).
 *
 * Replaces the former `NotificationSettingsDataDto` response class.
 * Response schemas intentionally carry no `.strict()` / `.default()` so
 * outbound parsing tolerates whatever the service layer produces.
 */
export const notificationSettingsSchema = z.object({
  isHealthAlertsEnabled: z.boolean(),
  isWeeklyInsightEnabled: z.boolean(),
  isWaterRemindersEnabled: z.boolean(),
  isSleepReminderEnabled: z.boolean(),
  sleepBedtimeMinutes: z.number().int().nullable(),
  sleepWakeTimeMinutes: z.number().int().nullable(),
  isProactiveAssistantEnabled: z.boolean(),
  isDndEnabled: z.boolean(),
  dndStartMinutes: z.number().int().nullable(),
  dndEndMinutes: z.number().int().nullable(),
  configured: z
    .boolean()
    .describe('Whether the user has a persisted preference row.'),
  updatedAt: z.string().nullable(),
});

/** Strongly typed notification preferences resource. */
export type NotificationSettingsDataDto = z.infer<
  typeof notificationSettingsSchema
>;

/** Backwards-compatible response alias kept for the former DTO class name. */
export type NotificationSettingsResponseDto = NotificationSettingsDataDto;
