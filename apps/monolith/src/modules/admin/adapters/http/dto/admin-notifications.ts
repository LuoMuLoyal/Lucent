import { z } from 'zod';

/** Highest number of user ids accepted by one admin broadcast. */
export const ADMIN_NOTIFICATION_MAX_RECIPIENTS = 100;

export const adminNotificationSendSchema = z
  .object({
    userIds: z
      .array(z.uuid())
      .min(1)
      .max(ADMIN_NOTIFICATION_MAX_RECIPIENTS)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: 'userIds must not contain duplicates',
      }),
    title: z.string().trim().min(1).max(120),
    content: z.string().trim().min(1).max(2_000),
    action: z.string().trim().min(1).max(200).nullish(),
    actionPayload: z.unknown().nullish(),
    push: z.boolean().default(true),
  })
  .strict();

export type AdminNotificationSendDto = z.infer<
  typeof adminNotificationSendSchema
>;

/** Outcome of one recipient: in-app write plus optional push attempt. */
export const adminNotificationSendResultSchema = z
  .object({
    userId: z.string(),
    notificationId: z.string().nullable(),
    inApp: z.enum(['created', 'failed']),
    push: z.enum(['skipped', 'sent', 'not_configured', 'failed']),
    error: z.string().nullable(),
  })
  .strict();

export type AdminNotificationSendResultDto = z.infer<
  typeof adminNotificationSendResultSchema
>;

export const adminNotificationSendResponseSchema = z
  .object({
    sentAt: z.string(),
    results: z.array(adminNotificationSendResultSchema),
  })
  .strict();

export type AdminNotificationSendResponseDto = z.infer<
  typeof adminNotificationSendResponseSchema
>;
