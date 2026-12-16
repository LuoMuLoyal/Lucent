import { z } from 'zod';

export const createAttachmentUploadSchema = z
  .object({
    contentType: z
      .string()
      .min(1)
      .regex(/^[a-z]+\/[-a-z0-9+.]+$/i)
      .describe(
        'Declared image MIME type; re-verified from bytes on completion.',
      ),
    sizeBytes: z
      .number()
      .int()
      .positive()
      .describe('Declared file size in bytes.'),
  })
  .strict();

export type CreateAttachmentUploadDto = z.infer<
  typeof createAttachmentUploadSchema
>;

export const attachmentUploadResponseSchema = z.object({
  attachmentId: z.string().meta({ example: 'att_9f2c1e4a7b8d4c6e' }),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  uploadUrl: z.string(),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.string(),
  maxSizeBytes: z.number().int(),
});

export const attachmentViewSchema = z.object({
  id: z.string().meta({ example: 'att_9f2c1e4a7b8d4c6e' }),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  status: z.literal('ready'),
  url: z.string(),
});
