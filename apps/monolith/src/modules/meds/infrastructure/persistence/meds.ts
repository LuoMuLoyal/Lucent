import { Injectable, Logger } from '@nestjs/common';
import {
  dateOnlyFromDb,
  dateOnlyFromDbOrNull,
  dateOnlyToDb,
  dateOnlyToDbOrNull,
  PrismaService,
  toJsonValue,
} from '../../../../prisma/index.js';
import type {
  MedStock,
  MedTaper,
} from '../../../../common/contracts/prisma.js';
import { parseTaperPhases } from '../../domain/meds/meds.js';
import {
  Meds,
  type StockData,
  type StockWrite,
  type TaperData,
  type TaperWrite,
} from '../../domain/meds/med-store.js';

function toStockData(row: MedStock): StockData {
  return {
    medId: row.medId,
    stock: row.stock,
    total: row.total,
    refillAt: dateOnlyFromDbOrNull(row.refillAt),
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class PrismaMeds extends Meds {
  private readonly logger = new Logger(PrismaMeds.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listStock(userId: string): Promise<StockData[]> {
    const rows = await this.prisma.orm.MedStock.where({ userId }).all();
    return rows.map(toStockData);
  }

  async saveStock(
    userId: string,
    medId: string,
    input: StockWrite,
  ): Promise<StockData> {
    const row = await this.prisma.orm.MedStock.upsert({
      conflictOn: ['medId'],
      create: {
        userId,
        medId,
        stock: input.stock,
        total: input.total,
        refillAt: dateOnlyToDbOrNull(input.refillAt),
      },
      update: {
        stock: input.stock,
        total: input.total,
        refillAt: dateOnlyToDbOrNull(input.refillAt),
      },
    });
    return toStockData(row);
  }

  async deleteStock(userId: string, medId: string): Promise<void> {
    await this.prisma.orm.MedStock.where({ userId, medId }).deleteAndCount();
  }

  async findTaper(userId: string, medId: string): Promise<TaperData | null> {
    const row = await this.prisma.orm.MedTaper.where({ userId, medId }).first();
    if (row == null) return null;
    return this.toTaperData(row);
  }

  async saveTaper(
    userId: string,
    medId: string,
    input: TaperWrite,
  ): Promise<TaperData> {
    const phases = toJsonValue(
      input.phases.map((phase) => ({
        dose: phase.dose,
        unit: phase.unit,
        days: phase.days,
      })),
    );
    const row = await this.prisma.orm.MedTaper.upsert({
      conflictOn: ['medId'],
      create: {
        userId,
        medId,
        startsOn: dateOnlyToDb(input.startsOn),
        phases,
      },
      update: {
        startsOn: dateOnlyToDb(input.startsOn),
        phases,
      },
    });
    return this.toTaperData(row);
  }

  async deleteTaper(userId: string, medId: string): Promise<void> {
    await this.prisma.orm.MedTaper.where({ userId, medId }).deleteAndCount();
  }

  private toTaperData(row: MedTaper): TaperData {
    const phases = parseTaperPhases(row.phases);
    if (phases.length === 0) {
      this.logger.warn(
        `Stored taper phases for medicine ${row.medId} are invalid; returning empty`,
      );
    }
    return {
      medId: row.medId,
      startsOn: dateOnlyFromDb(row.startsOn),
      phases,
      updatedAt: row.updatedAt,
    };
  }
}
