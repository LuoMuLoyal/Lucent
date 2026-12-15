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

/** Push delivery ledger statuses; `not_configured` is distinct from a real failure. */
export const ADMIN_PUSH_DELIVERY_STATUSES = [
  'sent',
  'failed',
  'not_configured',
  'skipped',
  'pending',
] as const;

export const adminPushDeliverySchema = z
  .object({
    id: z.string(),
    batchId: z.string(),
    userId: z.string(),
    userEmail: z.string().nullable(),
    title: z.string(),
    notificationId: z.string().nullable(),
    status: z.enum(ADMIN_PUSH_DELIVERY_STATUSES),
    errorMessage: z.string().nullable(),
    attempts: z.number().int().nonnegative(),
    lastAttemptAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
  })
  .strict();

export type AdminPushDeliveryDto = z.infer<typeof adminPushDeliverySchema>;

export const adminPushDeliveryListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    status: z.enum(ADMIN_PUSH_DELIVERY_STATUSES).optional(),
    batchId: z.uuid().optional(),
    userId: z.uuid().optional(),
  })
  .strict();

export type AdminPushDeliveryListQueryDto = z.infer<
  typeof adminPushDeliveryListQuerySchema
>;

export const adminPushDeliveryListResponseSchema = z
  .object({
    items: z.array(adminPushDeliverySchema),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive().max(100),
  })
  .strict();

export type AdminPushDeliveryListResponseDto = z.infer<
  typeof adminPushDeliveryListResponseSchema
>;

export const adminPushRetryResponseSchema = z
  .object({
    id: z.string(),
    status: z.enum(ADMIN_PUSH_DELIVERY_STATUSES),
    attempts: z.number().int().nonnegative(),
    errorMessage: z.string().nullable(),
  })
  .strict();

export type AdminPushRetryResponseDto = z.infer<
  typeof adminPushRetryResponseSchema
>;
