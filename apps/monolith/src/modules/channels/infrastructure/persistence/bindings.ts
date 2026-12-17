import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../prisma/index.js';
import type {
  ChannelBindingState,
  ChannelPairingCodeState,
} from '../../domain/binding.js';
import { BindingRepository } from '../../domain/bindings.js';

@Injectable()
export class PrismaBindings extends BindingRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByPlatform(
    channel: string,
    platformUserId: string,
  ): Promise<ChannelBindingState | null> {
    const row = await this.prisma.channelBinding.findUnique({
      where: {
        channel_platformUserId: { channel, platformUserId },
      },
    });
    return row == null ? null : toBinding(row);
  }

  async findByUser(userId: string): Promise<ChannelBindingState[]> {
    const rows = await this.prisma.channelBinding.findMany({
      where: { userId },
      orderBy: [{ channel: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toBinding);
  }

  async findById(
    userId: string,
    bindingId: string,
  ): Promise<ChannelBindingState | null> {
    const row = await this.prisma.channelBinding.findFirst({
      where: { id: bindingId, userId },
    });
    return row == null ? null : toBinding(row);
  }

  async create(input: {
    userId: string;
    channel: string;
    platformUserId: string;
    platformConversationId: string | null;
  }): Promise<ChannelBindingState> {
    const row = await this.prisma.channelBinding.create({
      data: {
        userId: input.userId,
        channel: input.channel,
        platformUserId: input.platformUserId,
        platformConversationId: input.platformConversationId,
      },
    });
    return toBinding(row);
  }

  async updateConversation(
    bindingId: string,
    conversationId: string,
    platformConversationId: string | null,
  ): Promise<ChannelBindingState> {
    const row = await this.prisma.channelBinding.update({
      where: { id: bindingId },
      data: {
        conversationId,
        ...(platformConversationId != null ? { platformConversationId } : {}),
      },
    });
    return toBinding(row);
  }

  async delete(userId: string, bindingId: string): Promise<boolean> {
    const result = await this.prisma.channelBinding.deleteMany({
      where: { id: bindingId, userId },
    });
    return result.count > 0;
  }

  async createPairingCode(input: {
    userId: string;
    channel: string;
    code: string;
    expiresAt: Date;
  }): Promise<ChannelPairingCodeState> {
    const row = await this.prisma.channelPairingCode.create({
      data: {
        userId: input.userId,
        channel: input.channel,
        code: input.code,
        expiresAt: input.expiresAt,
      },
    });
    return toPairing(row);
  }

  async findUsablePairingCode(
    code: string,
  ): Promise<ChannelPairingCodeState | null> {
    const row = await this.prisma.channelPairingCode.findUnique({
      where: { code },
    });
    if (row == null) return null;
    if (row.usedAt != null) return null;
    if (row.expiresAt.getTime() <= Date.now()) return null;
    return toPairing(row);
  }

  async markPairingUsed(id: string, usedAt: Date): Promise<void> {
    await this.prisma.channelPairingCode.update({
      where: { id },
      data: { usedAt },
    });
  }
}

function toBinding(row: {
  id: string;
  userId: string;
  channel: string;
  platformUserId: string;
  platformConversationId: string | null;
  conversationId: string | null;
  enabled: boolean;
  updatedAt: Date;
}): ChannelBindingState {
  return {
    id: row.id,
    userId: row.userId,
    channel: row.channel,
    platformUserId: row.platformUserId,
    platformConversationId: row.platformConversationId,
    conversationId: row.conversationId,
    enabled: row.enabled,
    updatedAt: row.updatedAt,
  };
}

function toPairing(row: {
  id: string;
  userId: string;
  channel: string;
  code: string;
  expiresAt: Date;
  usedAt: Date | null;
}): ChannelPairingCodeState {
  return {
    id: row.id,
    userId: row.userId,
    channel: row.channel,
    code: row.code,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
  };
}
