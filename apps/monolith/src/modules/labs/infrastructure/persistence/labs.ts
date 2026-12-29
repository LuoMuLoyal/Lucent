import { Injectable } from '@nestjs/common';
import { and } from '@prisma/orm-postgres/orm-client';
import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
} from '../../../../prisma/index.js';
import type {
  LabReport,
  LabResult,
} from '../../../../common/contracts/prisma.js';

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

type ReportRow = LabReport & { results: LabResult[] };

@Injectable()
export class PrismaLabs extends Labs {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(query: LabListQuery): Promise<LabListResult> {
    let reports = this.prisma.orm.LabReport.where({ userId: query.userId });
    if (query.from != null) {
      const from = dateOnlyToDb(query.from);
      reports = reports.where((row) => row.occurredAt.gte(from));
    }
    if (query.to != null) {
      const to = dateOnlyToDb(query.to);
      reports = reports.where((row) => row.occurredAt.lte(to));
    }
    const [rows, counted] = await Promise.all([
      reports
        .select(
          'id',
          'title',
          'type',
          'lab',
          'occurredAt',
          'source',
          'createdAt',
          'updatedAt',
        )
        .include('results', (results) => results.count())
        .orderBy([
          (row) => row.occurredAt.desc(),
          (row) => row.createdAt.desc(),
        ])
        .limit(query.limit)
        .all(),
      reports.aggregate((agg) => ({ n: agg.count() })),
    ]);
    const items: LabReportSummary[] = rows.map((row) => ({
      id: row.id,
      title: row.title,
      type: row.type,
      lab: row.lab,
      occurredAt: dateOnlyFromDb(row.occurredAt),
      source: row.source,
      resultCount: row.results,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
    return { items, total: counted.n };
  }

  async find(userId: string, id: string): Promise<LabReportData | null> {
    const row = await this.prisma.orm.LabReport.where({ id, userId })
      .include('results', (results) =>
        results.orderBy([
          (result) => result.position.asc(),
          (result) => result.createdAt.asc(),
        ]),
      )
      .first();
    return row == null ? null : toReportData(row);
  }

  async create(userId: string, input: LabReportWrite): Promise<LabReportData> {
    return this.prisma.db.transaction(async (tx) => {
      const created = await tx.orm.public.LabReport.create({
        userId,
        title: input.title,
        type: input.type,
        lab: input.lab,
        occurredAt: dateOnlyToDb(input.occurredAt),
        note: input.note,
        source: input.source,
      });
      if (input.results.length > 0) {
        await tx.orm.public.LabResult.createAll(
          input.results.map((result) => ({
            ...result,
            userId,
            reportId: created.id,
          })),
        );
      }
      const row = await tx.orm.public.LabReport.where({ id: created.id })
        .include('results', (results) =>
          results.orderBy([
            (result) => result.position.asc(),
            (result) => result.createdAt.asc(),
          ]),
        )
        .firstOrThrow();
      return toReportData(row);
    });
  }

  async update(
    userId: string,
    id: string,
    patch: LabReportPatch,
    results?: LabResultWrite[],
  ): Promise<LabReportData | null> {
    return this.prisma.db.transaction(async (tx) => {
      const data: {
        title?: string;
        type?: string | null;
        lab?: string | null;
        occurredAt?: string;
        note?: string | null;
        source?: string | null;
      } = {};
      if (patch.title !== undefined) data.title = patch.title;
      if (patch.type !== undefined) data.type = patch.type;
      if (patch.lab !== undefined) data.lab = patch.lab;
      if (patch.occurredAt !== undefined)
        data.occurredAt = dateOnlyToDb(patch.occurredAt);
      if (patch.note !== undefined) data.note = patch.note;
      if (patch.source !== undefined) data.source = patch.source;

      const updated = await tx.orm.public.LabReport.where({
        id,
        userId,
      }).updateAndCount(data);
      if (updated === 0) return null;
      if (results !== undefined) {
        await tx.orm.public.LabResult.where({
          reportId: id,
          userId,
        }).deleteAndCount();
        if (results.length > 0) {
          await tx.orm.public.LabResult.createAll(
            results.map((result) => ({
              ...result,
              userId,
              reportId: id,
            })),
          );
        }
      }
      const row = await tx.orm.public.LabReport.where({ id, userId })
        .include('results', (include) =>
          include.orderBy([
            (result) => result.position.asc(),
            (result) => result.createdAt.asc(),
          ]),
        )
        .first();
      return row == null ? null : toReportData(row);
    });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.LabReport.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }

  async listResultFacts(query: LabTrendQuery): Promise<LabResultFact[]> {
    let results = this.prisma.orm.LabResult.where({
      userId: query.userId,
    }).where((row) => row.value.isNotNull());
    if (query.name != null) {
      const name = query.name;
      results = results.where((row) => row.name.ilike(name));
    }
    results = results.where((row) =>
      row.report.some((report) => {
        const parts = [report.userId.eq(query.userId)];
        if (query.from != null) {
          parts.push(report.occurredAt.gte(dateOnlyToDb(query.from)));
        }
        if (query.to != null) {
          parts.push(report.occurredAt.lte(dateOnlyToDb(query.to)));
        }
        return and(...parts);
      }),
    );
    const rows = await results
      .select(
        'reportId',
        'name',
        'value',
        'unit',
        'low',
        'high',
        'rangeText',
        'flag',
      )
      .include('report', (report) => report.select('occurredAt'))
      .orderBy([
        (row) => row.report.occurredAt.asc(),
        (row) => row.position.asc(),
        (row) => row.createdAt.asc(),
      ])
      .limit(LAB_MAX_TREND_POINTS)
      .all();
    return rows.flatMap((row) => {
      if (row.report == null) return [];
      return [
        {
          reportId: row.reportId,
          occurredAt: dateOnlyFromDb(row.report.occurredAt),
          name: row.name,
          value: row.value,
          unit: row.unit,
          low: row.low,
          high: row.high,
          rangeText: row.rangeText,
          flag: row.flag,
        },
      ];
    });
  }
}

function toReportData(row: ReportRow): LabReportData {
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
    occurredAt: dateOnlyFromDb(row.occurredAt),
    note: row.note,
    source: row.source,
    results,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
