import { z } from 'zod';

const OBJECT_KEY_MAX_LENGTH = 1024;

/**
 * Query schema of `DELETE /files/object`.
 *
 * Object keys contain `/` segments, so the key travels as a query parameter
 * instead of a path segment (encoded slashes are rejected by some proxies).
 */
export const deleteObjectQuerySchema = z
  .object({
    objectKey: z
      .string()
      .min(1)
      .max(OBJECT_KEY_MAX_LENGTH)
      .describe('Object key returned by POST /files/upload.'),
  })
  .strict();

/** Strongly typed query of `DELETE /files/object`. */
export type DeleteObjectQueryDto = z.infer<typeof deleteObjectQuerySchema>;
