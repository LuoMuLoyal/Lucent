import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import type { ThinkingEffort } from '../../domain/shared/model-values.js';
import {
  SelectionRepository,
  type SelectionRecord,
  type SelectionWrite,
} from '../../domain/selection/selection.js';

@Injectable()
export class PrismaModelSelections extends SelectionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUser(userId: string): Promise<SelectionRecord | null> {
    const row = await this.prisma.assistantModelSelection.findUnique({
      where: { userId },
    });
    if (row == null) return null;
    return {
      userId: row.userId,
      modelId: row.modelId,
      reasoningEffort: row.reasoningEffort as ThinkingEffort | null,
      configVersion: row.configVersion,
      updatedAt: row.updatedAt,
    };
  }

  async upsert(
    userId: string,
    write: SelectionWrite,
  ): Promise<SelectionRecord> {
    const row = await this.prisma.assistantModelSelection.upsert({
      where: { userId },
      create: {
        userId,
        modelId: write.modelId,
        reasoningEffort: write.reasoningEffort,
        configVersion: 1,
      },
      update: {
        modelId: write.modelId,
        reasoningEffort: write.reasoningEffort,
        configVersion: { increment: 1 },
      },
    });
    return {
      userId: row.userId,
      modelId: row.modelId,
      reasoningEffort: row.reasoningEffort as ThinkingEffort | null,
      configVersion: row.configVersion,
      updatedAt: row.updatedAt,
    };
  }

  async clear(userId: string): Promise<void> {
    await this.prisma.assistantModelSelection.deleteMany({ where: { userId } });
  }

  async countByModel(modelId: string): Promise<number> {
    return this.prisma.assistantModelSelection.count({
      where: { modelId },
    });
  }
}
