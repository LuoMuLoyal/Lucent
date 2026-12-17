import { z } from 'zod';

export const savePluginInstallSchema = z
  .object({
    version: z
      .string()
      .min(1)
      .describe('Installed plugin version (semver).')
      .meta({ example: '1.0.0' }),
    enabled: z
      .boolean()
      .describe('Whether the plugin is enabled for this user.')
      .meta({ example: true }),
    ifVersion: z
      .number()
      .int()
      .min(1)
      .nullable()
      .optional()
      .transform((value) => value ?? null)
      .describe(
        'Revision the client last read. Omit or send null for an unconditional write.',
      ),
  })
  .describe('Persist install/enable state for one plugin.');

export type SavePluginInstallDto = z.infer<typeof savePluginInstallSchema>;
