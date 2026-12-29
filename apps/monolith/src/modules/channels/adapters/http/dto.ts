import { z } from 'zod';

const CHANNEL_KEY_MAX_LENGTH = 64;
const PLATFORM_ID_MAX_LENGTH = 256;
const PAIRING_CODE_MAX_LENGTH = 32;
const MESSAGE_TEXT_MAX_LENGTH = 8000;
const LANGUAGE_MAX_LENGTH = 32;

export const channelDirectoryItemSchema = z
  .object({
    id: z.string().meta({ example: 'feishu' }),
    name: z.object({
      en: z.string(),
      zh: z.string(),
    }),
    pluginId: z.string().meta({ example: 'feishu' }),
    version: z.string().meta({ example: '0.1.5' }),
  })
  .describe('One official IM channel from the QwenPaw catalog.');

export const channelDirectoryResponseSchema = z
  .object({
    items: z.array(channelDirectoryItemSchema),
  })
  .describe('Official IM channel directory.');

export const channelBindingSchema = z
  .object({
    id: z.uuid(),
    channel: z.string(),
    platformUserId: z.string(),
    platformConversationId: z.string().nullable(),
    conversationId: z.string().nullable(),
    enabled: z.boolean(),
    updatedAt: z.string(),
  })
  .describe('One user↔platform binding.');

export const channelBindingListSchema = z
  .object({
    items: z.array(channelBindingSchema),
  })
  .describe('Bindings for the authenticated user.');

export const createChannelPairingSchema = z
  .object({
    channel: z
      .string()
      .max(CHANNEL_KEY_MAX_LENGTH)
      .optional()
      .describe('Target channel key; omit or empty for any channel.'),
  })
  .strict();

export type CreateChannelPairingDto = z.infer<
  typeof createChannelPairingSchema
>;

export const channelPairingResponseSchema = z
  .object({
    code: z.string().meta({ example: 'abcd1234' }),
    expiresAt: z.string().meta({ example: '2026-12-18T12:00:00.000Z' }),
    channel: z.string().meta({ example: 'feishu' }),
  })
  .describe('Short-lived pairing code for IM bind.');

export const deletedBindingSchema = z.object({
  deleted: z.literal(true),
});

export const resolveChannelSchema = z
  .object({
    channel: z.string().min(1).max(CHANNEL_KEY_MAX_LENGTH),
    platformUserId: z.string().min(1).max(PLATFORM_ID_MAX_LENGTH),
    platformConversationId: z.string().max(PLATFORM_ID_MAX_LENGTH).optional(),
    pairingCode: z.string().max(PAIRING_CODE_MAX_LENGTH).optional(),
  })
  .strict();

export type ResolveChannelDto = z.infer<typeof resolveChannelSchema>;

export const resolveChannelResponseSchema = z
  .object({
    bound: z.boolean(),
    reason: z
      .enum(['unbound', 'disabled', 'unknown_channel', 'invalid_pairing'])
      .optional(),
    bindingId: z.uuid().optional(),
    userId: z.uuid().optional(),
    conversationId: z.string().nullable().optional(),
    channel: z.string().optional(),
    platformUserId: z.string().optional(),
  })
  .describe('Sidecar resolve outcome for one inbound speaker.');

export const channelTurnSchema = z
  .object({
    userId: z.uuid(),
    text: z.string().min(1).max(MESSAGE_TEXT_MAX_LENGTH),
    conversationId: z.string().max(CHANNEL_KEY_MAX_LENGTH).optional(),
    bindingId: z.uuid().optional(),
    platformConversationId: z.string().max(PLATFORM_ID_MAX_LENGTH).optional(),
    language: z.string().max(LANGUAGE_MAX_LENGTH).optional(),
  })
  .strict();

export type ChannelTurnDto = z.infer<typeof channelTurnSchema>;

export const channelTurnResponseSchema = z
  .object({
    conversationId: z
      .string()
      .meta({ example: '0f4d3c1a-8b7e-4a2f-9c6d-5e3b1a2c4d6e' }),
    content: z.string().meta({ example: '你好，我是 Lucent 助手。' }),
  })
  .describe('Assistant turn result for the channel sidecar.');

export const channelBotSchema = z
  .object({
    id: z.uuid(),
    channel: z.string(),
    enabled: z.boolean(),
    hasSecrets: z.boolean(),
    config: z.record(z.string(), z.unknown()).nullable(),
    updatedAt: z.string(),
  })
  .describe('Bot credential metadata without secret plaintext.');

export const channelBotListSchema = z
  .object({
    items: z.array(channelBotSchema),
  })
  .describe('Bot credentials for the authenticated user.');

export const saveChannelBotSchema = z
  .object({
    enabled: z.boolean(),
    secrets: z.record(z.string(), z.string()).optional(),
    clearSecrets: z.boolean().optional(),
    config: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict();

export type SaveChannelBotDto = z.infer<typeof saveChannelBotSchema>;

export const deletedBotSchema = z.object({
  deleted: z.literal(true),
});

export const sidecarChannelConfigItemSchema = z
  .object({
    userId: z.uuid(),
    channel: z.string(),
    config: z.record(z.string(), z.unknown()).nullable(),
    secrets: z.record(z.string(), z.string()),
  })
  .describe('One enabled channel config for the sidecar (secrets decrypted).');

export const sidecarChannelConfigSchema = z
  .object({
    items: z.array(sidecarChannelConfigItemSchema),
  })
  .describe('Enabled channel bot configs for apps/channel.');

export const sendChannelMessageSchema = z
  .object({
    channel: z.string().min(1).max(CHANNEL_KEY_MAX_LENGTH),
    bindingId: z.uuid(),
    text: z.string().min(1).max(MESSAGE_TEXT_MAX_LENGTH),
  })
  .strict();

export type SendChannelMessageDto = z.infer<typeof sendChannelMessageSchema>;

export const sendChannelMessageResponseSchema = z
  .object({
    ok: z.literal(true).meta({ example: true }),
  })
  .describe('Outbound IM send accepted by the channel sidecar.');
