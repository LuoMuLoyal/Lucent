import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';

import { LAB_MAX_TREND_POINTS } from '../../domain/labs/labs.js';
import {
  Labs,
  type LabListQuery,
  type LabListResult,
  type LabReportData,
  type LabReportPatch,
  type LabReportSummary,
  type LabReportWrite,
  type LabResultData,
  type LabResultFact,
  type LabResultWrite,
  type LabTrendQuery,
} from '../../domain/labs/reports.js';

type ReportWithResults = Prisma.LabReportGetPayload<{
  include: { results: true };
}>;

interface SummaryRow {
  id: string;
  title: string;
  type: string | null;
  lab: string | null;
  occurredAt: Date;
  source: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { results: number };
}

const resultOrder: Prisma.LabResultOrderByWithRelationInput[] = [
  { position: 'asc' },
  { createdAt: 'asc' },
];

@Injectable()
export class PrismaLabs extends Labs {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(query: LabListQuery): Promise<LabListResult> {
    const where: Prisma.LabReportWhereInput = {
      userId: query.userId,
      ...(query.from != null || query.to != null
        ? {
            occurredAt: {
              ...(query.from == null ? {} : { gte: query.from }),
              ...(query.to == null ? {} : { lte: query.to }),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.labReport.findMany({
        where,
        select: {
          id: true,
          title: true,
          type: true,
          lab: true,
          occurredAt: true,
          source: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { results: true } },
        },
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        take: query.limit,
      }),
      this.prisma.labReport.count({ where }),
    ]);
    const items: LabReportSummary[] = (rows as SummaryRow[]).map((row) => ({
      id: row.id,
      title: row.title,
      type: row.type,
      lab: row.lab,
      occurredAt: row.occurredAt,
      source: row.source,
      resultCount: row._count.results,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
    return { items, total };
  }

  async find(userId: string, id: string): Promise<LabReportData | null> {
    const row = await this.prisma.labReport.findFirst({
      where: { id, userId },
      include: { results: { orderBy: resultOrder } },
    });
    return row == null ? null : toReportData(row);
  }

  async create(userId: string, input: LabReportWrite): Promise<LabReportData> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.labReport.create({
        data: {
          userId,
          title: input.title,
          type: input.type,
          lab: input.lab,
          occurredAt: input.occurredAt,
          note: input.note,
          source: input.source,
        },
      });
      if (input.results.length > 0) {
        await tx.labResult.createMany({
          data: input.results.map((result) => ({
            ...result,
            userId,
            reportId: created.id,
          })),
        });
      }
      const row = await tx.labReport.findUniqueOrThrow({
        where: { id: created.id },
        include: { results: { orderBy: resultOrder } },
      });
      return toReportData(row);
    });
  }

  async update(
    userId: string,
    id: string,
    patch: LabReportPatch,
    results?: LabResultWrite[],
  ): Promise<LabReportData | null> {
    return this.prisma.$transaction(async (tx) => {
      const data: Prisma.LabReportUpdateManyMutationInput = {};
      if (patch.title !== undefined) data.title = patch.title;
      if (patch.type !== undefined) data.type = patch.type;
      if (patch.lab !== undefined) data.lab = patch.lab;
      if (patch.occurredAt !== undefined) data.occurredAt = patch.occurredAt;
      if (patch.note !== undefined) data.note = patch.note;
      if (patch.source !== undefined) data.source = patch.source;

      const { count } = await tx.labReport.updateMany({
        where: { id, userId },
        data,
      });
      if (count === 0) return null;
      if (results !== undefined) {
        await tx.labResult.deleteMany({ where: { reportId: id, userId } });
        if (results.length > 0) {
          await tx.labResult.createMany({
            data: results.map((result) => ({
              ...result,
              userId,
              reportId: id,
            })),
          });
        }
      }
      const row = await tx.labReport.findFirst({
        where: { id, userId },
        include: { results: { orderBy: resultOrder } },
      });
      return row == null ? null : toReportData(row);
    });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.labReport.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }

  async listResultFacts(query: LabTrendQuery): Promise<LabResultFact[]> {
    const rows = await this.prisma.labResult.findMany({
      where: {
        userId: query.userId,
        value: { not: null },
        ...(query.name == null
          ? {}
          : { name: { equals: query.name, mode: 'insensitive' } }),
        report: {
          userId: query.userId,
          ...(query.from != null || query.to != null
            ? {
                occurredAt: {
                  ...(query.from == null ? {} : { gte: query.from }),
                  ...(query.to == null ? {} : { lte: query.to }),
                },
              }
            : {}),
        },
      },
      select: {
        reportId: true,
        name: true,
        value: true,
        unit: true,
        low: true,
        high: true,
        rangeText: true,
        flag: true,
        report: { select: { occurredAt: true } },
      },
      orderBy: [
        { report: { occurredAt: 'asc' } },
        { position: 'asc' },
        { createdAt: 'asc' },
      ],
      take: LAB_MAX_TREND_POINTS,
    });
    return rows.map((row) => ({
      reportId: row.reportId,
      occurredAt: row.report.occurredAt,
      name: row.name,
      value: row.value,
      unit: row.unit,
      low: row.low,
      high: row.high,
      rangeText: row.rangeText,
      flag: row.flag,
    }));
  }
}

function toReportData(row: ReportWithResults): LabReportData {
  const results: LabResultData[] = row.results.map((result) => ({
    id: result.id,
    userId: result.userId,
    reportId: result.reportId,
    name: result.name,
    value: result.value,
    text: result.text,
    unit: result.unit,
    low: result.low,
    high: result.high,
    rangeText: result.rangeText,
    flag: result.flag,
    position: result.position,
    createdAt: result.createdAt,
    updatedAt: result.updatedAt,
  }));
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    type: row.type,
    lab: row.lab,
    occurredAt: row.occurredAt,
    note: row.note,
    source: row.source,
    results,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
