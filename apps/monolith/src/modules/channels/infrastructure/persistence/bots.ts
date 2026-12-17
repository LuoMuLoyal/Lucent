import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';

import { PrismaService } from '../../../../prisma/index.js';
import type {
  ChannelBotSecretParts,
  ChannelBotState,
} from '../../domain/bot.js';
import { BotCredentialRepository } from '../../domain/bots.js';

@Injectable()
export class PrismaBots extends BotCredentialRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUser(userId: string): Promise<ChannelBotState[]> {
    const rows = await this.prisma.channelBotCredential.findMany({
      where: { userId },
      orderBy: { channel: 'asc' },
    });
    return rows.map(toState);
  }

  async findOne(
    userId: string,
    channel: string,
  ): Promise<ChannelBotState | null> {
    const row = await this.prisma.channelBotCredential.findUnique({
      where: { userId_channel: { userId, channel } },
    });
    return row == null ? null : toState(row);
  }

  async findEnabledWithSecrets(): Promise<
    Array<{
      userId: string;
      channel: string;
      enabled: boolean;
      config: Record<string, unknown> | null;
      secrets: ChannelBotSecretParts | null;
      updatedAt: Date;
    }>
  > {
    const rows = await this.prisma.channelBotCredential.findMany({
      where: { enabled: true },
      orderBy: [{ channel: 'asc' }, { updatedAt: 'desc' }],
    });
    return rows.map((row) => ({
      userId: row.userId,
      channel: row.channel,
      enabled: row.enabled,
      config: asConfig(row.config),
      secrets:
        row.cipher != null && row.iv != null && row.tag != null
          ? {
              cipher: Buffer.from(row.cipher),
              iv: Buffer.from(row.iv),
              tag: Buffer.from(row.tag),
            }
          : null,
      updatedAt: row.updatedAt,
    }));
  }

  async upsert(write: {
    userId: string;
    channel: string;
    enabled: boolean;
    secrets: ChannelBotSecretParts | null | undefined;
    clearSecrets: boolean;
    config: Record<string, unknown> | null | undefined;
  }): Promise<ChannelBotState> {
    const existing = await this.prisma.channelBotCredential.findUnique({
      where: {
        userId_channel: { userId: write.userId, channel: write.channel },
      },
    });

    let cipher: Uint8Array<ArrayBuffer> | null =
      existing?.cipher == null ? null : asBytes(Buffer.from(existing.cipher));
    let iv: Uint8Array<ArrayBuffer> | null =
      existing?.iv == null ? null : asBytes(Buffer.from(existing.iv));
    let tag: Uint8Array<ArrayBuffer> | null =
      existing?.tag == null ? null : asBytes(Buffer.from(existing.tag));

    if (write.clearSecrets) {
      cipher = null;
      iv = null;
      tag = null;
    } else if (write.secrets != null) {
      cipher = asBytes(write.secrets.cipher);
      iv = asBytes(write.secrets.iv);
      tag = asBytes(write.secrets.tag);
    }

    const createConfig =
      write.config === undefined || write.config === null
        ? Prisma.JsonNull
        : (write.config as Prisma.InputJsonValue);

    const row = await this.prisma.channelBotCredential.upsert({
      where: {
        userId_channel: { userId: write.userId, channel: write.channel },
      },
      create: {
        userId: write.userId,
        channel: write.channel,
        enabled: write.enabled,
        cipher,
        iv,
        tag,
        config: createConfig,
      },
      update: {
        enabled: write.enabled,
        cipher,
        iv,
        tag,
        ...(write.config !== undefined
          ? {
              config:
                write.config === null
                  ? Prisma.JsonNull
                  : (write.config as Prisma.InputJsonValue),
            }
          : {}),
      },
    });
    return toState(row);
  }

  async delete(userId: string, channel: string): Promise<boolean> {
    const result = await this.prisma.channelBotCredential.deleteMany({
      where: { userId, channel },
    });
    return result.count > 0;
  }
}

function toState(row: {
  id: string;
  userId: string;
  channel: string;
  enabled: boolean;
  cipher: Uint8Array | null;
  config: unknown;
  updatedAt: Date;
}): ChannelBotState {
  return {
    id: row.id,
    userId: row.userId,
    channel: row.channel,
    enabled: row.enabled,
    hasSecrets: row.cipher != null,
    config: asConfig(row.config),
    updatedAt: row.updatedAt,
  };
}

function asConfig(value: unknown): Record<string, unknown> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asBytes(value: Buffer): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(value);
}
