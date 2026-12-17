import { z } from 'zod';

export const listDirectoryQuerySchema = z
  .object({
    appVersion: z
      .string()
      .min(1)
      .describe('Client app semver used to filter compatible plugin versions.')
      .meta({ example: '0.1.0' }),
  })
  .describe('Plugin directory query.');

export type ListDirectoryQueryDto = z.infer<typeof listDirectoryQuerySchema>;
