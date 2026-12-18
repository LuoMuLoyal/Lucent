import { z } from 'zod';

import { contextResponseSchema } from '../../../../context/index.js';
import type { UserDataExport } from '../../../application/ports/user-data-export.js';

const accountSchema = z.object({
  id: z.string().describe('User id.'),
  email: z.string().nullable().describe('Account email.'),
  nickname: z.string().nullable().describe('Display nickname.'),
  avatar: z.string().nullable().describe('Avatar URL.'),
  status: z.string().describe('Account status.'),
  emailVerifiedAt: z.string().nullable().describe('Email verification time.'),
  lastLoginAt: z.string().nullable().describe('Last login time.'),
  createdAt: z.string().describe('Account creation time (ISO 8601).'),
  updatedAt: z.string().describe('Last account update time (ISO 8601).'),
});

const recordAttachmentSchema = z.object({
  id: z.string().describe('Attachment id.'),
  kind: z.string().describe('Attachment kind.'),
  objectKey: z.string().describe('Object storage key.'),
  bucket: z.string().nullable().describe('Object storage bucket.'),
  provider: z.string().nullable().describe('Object storage provider.'),
  fileName: z.string().nullable().describe('Original file name.'),
  contentType: z.string().nullable().describe('Media type.'),
  sizeBytes: z.number().nullable().describe('File size in bytes.'),
  width: z.number().nullable().describe('Image width in pixels.'),
  height: z.number().nullable().describe('Image height in pixels.'),
  publicUrl: z.string().nullable().describe('Public URL when available.'),
  createdAt: z.string().describe('Upload time (ISO 8601).'),
});

const dailyRecordSchema = z.object({
  id: z.string().describe('Record id.'),
  kind: z.string().describe('Record kind.'),
  healthEventId: z.string().nullable().describe('Linked health event id.'),
  occurredAt: z.string().describe('Occurred date (YYYY-MM-DD).'),
  occurredTime: z.string().nullable().describe('Occurred time (HH:mm).'),
  title: z.string().nullable().describe('Record title.'),
  value: z.string().nullable().describe('Record value.'),
  unit: z.string().nullable().describe('Value unit.'),
  note: z.string().nullable().describe('Free-text note.'),
  source: z.string().nullable().describe('Record source.'),
  payload: z
    .record(z.string(), z.unknown())
    .nullable()
    .describe('Structured kind-specific payload.'),
  mealAnalysisStatus: z.string().nullable().describe('Meal analysis status.'),
  mealAnalysisUpdatedAt: z
    .string()
    .nullable()
    .describe('Meal analysis update time (ISO 8601).'),
  mealAnalysisFailureReason: z
    .string()
    .nullable()
    .describe('Meal analysis failure reason.'),
  mealHeadline: z.string().nullable().describe('Meal summary headline.'),
  mealCalorieMin: z
    .number()
    .nullable()
    .describe('Meal energy estimate lower bound (kcal).'),
  mealCalorieMax: z
    .number()
    .nullable()
    .describe('Meal energy estimate upper bound (kcal).'),
  mealCalorieBucket: z.string().nullable().describe('Meal energy bucket.'),
  attachments: z.array(recordAttachmentSchema).describe('Record attachments.'),
  createdAt: z.string().describe('Creation time (ISO 8601).'),
  updatedAt: z.string().describe('Update time (ISO 8601).'),
});

const reminderSchema = z.object({
  id: z.string().describe('Reminder id.'),
  currentMedicineId: z
    .string()
    .nullable()
    .describe('Linked current medicine id.'),
  label: z.string().nullable().describe('Reminder label.'),
  scheduledHour: z.number().describe('Local hour (0-23).'),
  scheduledMinute: z.number().describe('Local minute (0-59).'),
  daysOfWeek: z
    .array(z.number())
    .nullable()
    .describe('Weekday numbers, or null for every day.'),
  startDate: z.string().nullable().describe('Start date (YYYY-MM-DD).'),
  endDate: z.string().nullable().describe('End date (YYYY-MM-DD).'),
  isActive: z.boolean().describe('Whether the reminder is active.'),
  note: z.string().nullable().describe('Free-text note.'),
  createdAt: z.string().describe('Creation time (ISO 8601).'),
  updatedAt: z.string().describe('Update time (ISO 8601).'),
});

const doseLogSchema = z.object({
  id: z.string().describe('Dose log id.'),
  healthEventId: z.string().nullable().describe('Linked health event id.'),
  currentMedicineId: z
    .string()
    .nullable()
    .describe('Linked current medicine id.'),
  reminderId: z.string().nullable().describe('Linked reminder id.'),
  status: z.string().describe('Dose log status.'),
  scheduledFor: z.string().describe('Scheduled date (YYYY-MM-DD).'),
  scheduledTime: z.string().nullable().describe('Scheduled time (HH:mm).'),
  doseText: z.string().nullable().describe('Dose text.'),
  note: z.string().nullable().describe('Free-text note.'),
  source: z.string().nullable().describe('Dose log source.'),
  takenAt: z.string().nullable().describe('Taken time (ISO 8601).'),
  createdAt: z.string().describe('Creation time (ISO 8601).'),
  updatedAt: z.string().describe('Update time (ISO 8601).'),
});

const checkInSchema = z.object({
  id: z.string().describe('Check-in id.'),
  date: z.string().describe('Calendar day (YYYY-MM-DD).'),
  outcome: z.string().describe('Outcome reported that day.'),
  createdAt: z.string().describe('Creation time (ISO 8601).'),
  updatedAt: z.string().describe('Update time (ISO 8601).'),
});

const healthEventSchema = z.object({
  id: z.string().describe('Health event id.'),
  title: z.string().describe('Event title.'),
  kind: z.string().describe('Event kind.'),
  status: z.string().describe('Event status.'),
  startedAt: z.string().describe('Start time (ISO 8601).'),
  endedAt: z.string().nullable().describe('End time (ISO 8601).'),
  outcome: z.string().nullable().describe('Final outcome.'),
  reasonRecordId: z
    .string()
    .nullable()
    .describe('Reason record id when linked.'),
  currentMedicineIds: z
    .array(z.string())
    .describe('Linked current medicine ids.'),
  checkIns: z.array(checkInSchema).describe('Daily check-in history.'),
});

const settingsSchema = z.object({
  digestEnabled: z.boolean().describe('Whether AI summaries are enabled.'),
  dataSharingConsent: z
    .boolean()
    .describe('Consent to anonymized data sharing.'),
  assistantEnabled: z.boolean().describe('Whether the assistant is enabled.'),
  assistantMemoryEnabled: z
    .boolean()
    .describe('Whether assistant memory is enabled.'),
  assistantAgentMode: z
    .enum(['default', 'graph', 'deepagents'])
    .describe('Selected assistant agent mode.'),
  waterTargetCount: z.number().describe('Daily water target in glasses.'),
  assistantContext: z
    .object({
      healthProfile: z.boolean(),
      records: z.boolean(),
      sleepRecords: z.boolean(),
      currentMedicines: z.boolean(),
    })
    .describe('Assistant health-context permissions.'),
  updatedAt: z.string().nullable().describe('Last update time (ISO 8601).'),
  passwordReauthenticationRequired: z
    .boolean()
    .describe('Whether sensitive actions require password re-entry.'),
});

const userDataExportShape = z
  .object({
    schemaVersion: z
      .number()
      .int()
      .describe('Version of this portability document shape; currently 1.'),
    exportedAt: z.string().describe('Generation time (ISO 8601).'),
    account: accountSchema.describe('Account identity and profile fields.'),
    healthContext: contextResponseSchema.describe(
      'Health profile, allergies, conditions, and active/archived medicines.',
    ),
    dailyRecords: z
      .array(dailyRecordSchema)
      .describe('All non-deleted daily records.'),
    reminders: z
      .array(reminderSchema)
      .describe('All non-deleted medicine reminders.'),
    doseLogs: z
      .array(doseLogSchema)
      .describe('All non-deleted medication dose logs.'),
    healthEvents: z
      .array(healthEventSchema)
      .describe('All non-deleted health events with check-ins.'),
    settings: settingsSchema.describe(
      'User settings and assistant preferences.',
    ),
  })
  .describe('Complete portable export of the authenticated user health data.');

export const userDataExportSchema =
  userDataExportShape satisfies z.ZodType<UserDataExport>;

export type UserDataExportDto = UserDataExport;
