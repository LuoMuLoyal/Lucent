import type { ChannelBotSecretParts, ChannelBotState } from './bot.js';

export abstract class BotCredentialRepository {
  abstract findByUser(userId: string): Promise<ChannelBotState[]>;

  abstract findOne(
    userId: string,
    channel: string,
  ): Promise<ChannelBotState | null>;

  abstract findEnabledWithSecrets(): Promise<
    Array<{
      userId: string;
      channel: string;
      enabled: boolean;
      config: Record<string, unknown> | null;
      secrets: ChannelBotSecretParts | null;
      updatedAt: Date;
    }>
  >;

  abstract upsert(write: {
    userId: string;
    channel: string;
    enabled: boolean;
    secrets: ChannelBotSecretParts | null | undefined;
    clearSecrets: boolean;
    /** `undefined` keeps the stored config; `null` clears it. */
    config: Record<string, unknown> | null | undefined;
  }): Promise<ChannelBotState>;

  abstract delete(userId: string, channel: string): Promise<boolean>;
}
