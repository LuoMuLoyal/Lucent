import { Injectable } from '@nestjs/common';

import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  ChannelBinding,
  ChannelPairingCode,
} from '../../../../common/contracts/prisma.js';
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
    const row = await this.prisma.orm.ChannelBinding.where({
      channel,
      platformUserId,
    }).first();
    return row == null ? null : toBinding(row);
  }

  async findByUser(userId: string): Promise<ChannelBindingState[]> {
    const rows = await this.prisma.orm.ChannelBinding.where({ userId })
      .orderBy([
        (binding) => binding.channel.asc(),
        (binding) => binding.createdAt.asc(),
      ])
      .all();
    return rows.map(toBinding);
  }

  async findById(
    userId: string,
    bindingId: string,
  ): Promise<ChannelBindingState | null> {
    const row = await this.prisma.orm.ChannelBinding.where({
      id: bindingId,
      userId,
    }).first();
    return row == null ? null : toBinding(row);
  }

  async create(input: {
    userId: string;
    channel: string;
    platformUserId: string;
    platformConversationId: string | null;
  }): Promise<ChannelBindingState> {
    const row = await this.prisma.orm.ChannelBinding.create({
      userId: input.userId,
      channel: input.channel,
      platformUserId: input.platformUserId,
      platformConversationId: input.platformConversationId,
    });
    return toBinding(row);
  }

  async updateConversation(
    bindingId: string,
    conversationId: string,
    platformConversationId: string | null,
  ): Promise<ChannelBindingState> {
    const row = await this.prisma.orm.ChannelBinding.where({
      id: bindingId,
    }).updateFirst({
      conversationId,
      ...(platformConversationId != null ? { platformConversationId } : {}),
    });
    if (row == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: 'Channel binding not found',
        }),
      );
    }
    return toBinding(row);
  }

  async delete(userId: string, bindingId: string): Promise<boolean> {
    const count = await this.prisma.orm.ChannelBinding.where({
      id: bindingId,
      userId,
    }).deleteAndCount();
    return count > 0;
  }

  async createPairingCode(input: {
    userId: string;
    channel: string;
    code: string;
    expiresAt: Date;
  }): Promise<ChannelPairingCodeState> {
    const row = await this.prisma.orm.ChannelPairingCode.create({
      userId: input.userId,
      channel: input.channel,
      code: input.code,
      expiresAt: input.expiresAt,
    });
    return toPairing(row);
  }

  async findUsablePairingCode(
    code: string,
  ): Promise<ChannelPairingCodeState | null> {
    const row = await this.prisma.orm.ChannelPairingCode.where({
      code,
    }).first();
    if (row == null) return null;
    if (row.usedAt != null) return null;
    if (row.expiresAt.getTime() <= Date.now()) return null;
    return toPairing(row);
  }

  async markPairingUsed(id: string, usedAt: Date): Promise<void> {
    await this.prisma.orm.ChannelPairingCode.where({ id }).updateFirst({
      usedAt,
    });
  }
}

function toBinding(row: ChannelBinding): ChannelBindingState {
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

function toPairing(row: ChannelPairingCode): ChannelPairingCodeState {
  return {
    id: row.id,
    userId: row.userId,
    channel: row.channel,
    code: row.code,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
  };
}
