import { Injectable } from '@nestjs/common';

import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  AgentThreadRecord,
  AgentTriggerRecord,
  TriggerDisposition,
} from '../../domain/model.js';
import { AgentDispatchStore } from '../../domain/store.js';

@Injectable()
export class PrismaAgentDispatchStore extends AgentDispatchStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findTriggerBySourceEvent(
    userId: string,
    source: string,
    sourceEventId: string,
  ): Promise<AgentTriggerRecord | null> {
    const row = await this.prisma.agentTrigger.findUnique({
      where: {
        userId_source_sourceEventId: { userId, source, sourceEventId },
      },
    });
    return row == null ? null : mapTrigger(row);
  }

  async upsertThread(input: {
    readonly userId: string;
    readonly key: string;
    readonly source: string;
    readonly meta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentThreadRecord> {
    const metaJson =
      input.meta == null ? null : (input.meta as Prisma.InputJsonValue);
    const row = await this.prisma.agentThread.upsert({
      where: {
        userId_key: { userId: input.userId, key: input.key },
      },
      create: {
        userId: input.userId,
        key: input.key,
        source: input.source,
        ...(metaJson == null ? {} : { meta: metaJson }),
      },
      update: {
        source: input.source,
        ...(metaJson == null ? {} : { meta: metaJson }),
      },
    });
    return mapThread(row);
  }

  async insertTrigger(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly source: string;
    readonly sourceEventId: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly disposition: TriggerDisposition;
    readonly receivedAt: Date;
  }): Promise<AgentTriggerRecord> {
    const row = await this.prisma.agentTrigger.create({
      data: {
        userId: input.userId,
        threadId: input.threadId,
        source: input.source,
        sourceEventId: input.sourceEventId,
        payload: input.payload as Prisma.InputJsonValue,
        disposition: input.disposition,
        receivedAt: input.receivedAt,
      },
    });
    return mapTrigger(row);
  }
}

function mapThread(row: {
  id: string;
  userId: string;
  key: string;
  source: string;
  meta: unknown;
  expiredEvalCount: number;
  createdAt: Date;
  updatedAt: Date;
}): AgentThreadRecord {
  return {
    id: row.id,
    userId: row.userId,
    key: row.key,
    source: row.source,
    meta: asRecord(row.meta),
    expiredEvalCount: row.expiredEvalCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapTrigger(row: {
  id: string;
  userId: string;
  threadId: string;
  source: string;
  sourceEventId: string;
  payload: unknown;
  disposition: string;
  filterReason: string | null;
  receivedAt: Date;
}): AgentTriggerRecord {
  return {
    id: row.id,
    userId: row.userId,
    threadId: row.threadId,
    source: row.source,
    sourceEventId: row.sourceEventId,
    payload: asRecord(row.payload) ?? {},
    disposition: row.disposition as TriggerDisposition,
    filterReason: row.filterReason,
    receivedAt: row.receivedAt,
  };
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Readonly<Record<string, unknown>>;
}
