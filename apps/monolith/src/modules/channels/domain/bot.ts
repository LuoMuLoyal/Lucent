/**
 * Channel bot credential aggregate (sealed secrets + public config).
 */

export interface ChannelBotState {
  readonly id: string;
  readonly userId: string;
  readonly channel: string;
  readonly enabled: boolean;
  readonly hasSecrets: boolean;
  readonly config: Record<string, unknown> | null;
  readonly updatedAt: Date;
}

export interface ChannelBotSecretParts {
  readonly cipher: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
}

export interface ChannelBotWrite {
  readonly userId: string;
  readonly channel: string;
  readonly enabled: boolean;
  readonly secrets: ChannelBotSecretParts | null;
  readonly clearSecrets: boolean;
  readonly config: Record<string, unknown> | null;
}
