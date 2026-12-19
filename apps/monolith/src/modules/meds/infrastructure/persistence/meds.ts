import { Injectable, Logger } from '@nestjs/common';
import { toInputJsonValue } from '../../../../common/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import { parseTaperPhases } from '../../domain/meds/meds.js';
import {
  Meds,
  type StockData,
  type StockWrite,
  type TaperData,
  type TaperWrite,
} from '../../domain/meds/med-store.js';

@Injectable()
export class PrismaMeds extends Meds {
  private readonly logger = new Logger(PrismaMeds.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listStock(userId: string): Promise<StockData[]> {
    const rows = await this.prisma.medStock.findMany({ where: { userId } });
    return rows.map((row) => ({
      medId: row.medId,
      stock: row.stock,
      total: row.total,
      refillAt: row.refillAt,
      updatedAt: row.updatedAt,
    }));
  }

  async saveStock(
    userId: string,
    medId: string,
    input: StockWrite,
  ): Promise<StockData> {
    const row = await this.prisma.medStock.upsert({
      where: { medId },
      create: {
        userId,
        medId,
        stock: input.stock,
        total: input.total,
        refillAt: input.refillAt,
      },
      update: {
        stock: input.stock,
        total: input.total,
        refillAt: input.refillAt,
      },
    });
    return {
      medId: row.medId,
      stock: row.stock,
      total: row.total,
      refillAt: row.refillAt,
      updatedAt: row.updatedAt,
    };
  }

  async deleteStock(userId: string, medId: string): Promise<void> {
    await this.prisma.medStock.deleteMany({ where: { userId, medId } });
  }

  async findTaper(userId: string, medId: string): Promise<TaperData | null> {
    const row = await this.prisma.medTaper.findFirst({
      where: { userId, medId },
    });
    if (row == null) return null;
    const phases = parseTaperPhases(row.phases);
    if (phases.length === 0) {
      this.logger.warn(
        `Stored taper phases for medicine ${medId} are invalid; returning empty`,
      );
    }
    return {
      medId: row.medId,
      startsOn: row.startsOn,
      phases,
      updatedAt: row.updatedAt,
    };
  }

  async saveTaper(
    userId: string,
    medId: string,
    input: TaperWrite,
  ): Promise<TaperData> {
    const row = await this.prisma.medTaper.upsert({
      where: { medId },
      create: {
        userId,
        medId,
        startsOn: input.startsOn,
        phases: toInputJsonValue(input.phases),
      },
      update: {
        startsOn: input.startsOn,
        phases: toInputJsonValue(input.phases),
      },
    });
    return {
      medId: row.medId,
      startsOn: row.startsOn,
      phases: parseTaperPhases(row.phases),
      updatedAt: row.updatedAt,
    };
  }

  async deleteTaper(userId: string, medId: string): Promise<void> {
    await this.prisma.medTaper.deleteMany({ where: { userId, medId } });
  }
}
