import { Injectable } from '@nestjs/common';

import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import type { ChannelBotCredential } from '../../../../common/contracts/prisma.js';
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
    const rows = await this.prisma.orm.ChannelBotCredential.where({ userId })
      .orderBy((bot) => bot.channel.asc())
      .all();
    return rows.map(toState);
  }

  async findOne(
    userId: string,
    channel: string,
  ): Promise<ChannelBotState | null> {
    const row = await this.prisma.orm.ChannelBotCredential.where({
      userId,
      channel,
    }).first();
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
    const rows = await this.prisma.orm.ChannelBotCredential.where({
      enabled: true,
    })
      .orderBy([(bot) => bot.channel.asc(), (bot) => bot.updatedAt.desc()])
      .all();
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
    const existing = await this.prisma.orm.ChannelBotCredential.where({
      userId: write.userId,
      channel: write.channel,
    }).first();

    let cipher: Uint8Array | null =
      existing?.cipher == null ? null : asBytes(Buffer.from(existing.cipher));
    let iv: Uint8Array | null =
      existing?.iv == null ? null : asBytes(Buffer.from(existing.iv));
    let tag: Uint8Array | null =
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
        ? null
        : toJsonValue(write.config);

    const row = await this.prisma.orm.ChannelBotCredential.upsert({
      conflictOn: ['userId', 'channel'],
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
              config: write.config === null ? null : toJsonValue(write.config),
            }
          : {}),
      },
    });
    return toState(row);
  }

  async delete(userId: string, channel: string): Promise<boolean> {
    const count = await this.prisma.orm.ChannelBotCredential.where({
      userId,
      channel,
    }).deleteAndCount();
    return count > 0;
  }
}

function toState(row: ChannelBotCredential): ChannelBotState {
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

function asConfig(
  value: ChannelBotCredential['config'],
): Record<string, unknown> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asBytes(value: Buffer): Uint8Array {
  return Uint8Array.from(value);
}
