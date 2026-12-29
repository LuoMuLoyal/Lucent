import { Injectable } from '@nestjs/common';
import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import type { MedicineRiskCheckRecord } from '../../../../common/contracts/prisma.js';
import type { LucentTransaction } from '../../../../common/events/transaction-scope.js';
import type {
  RiskAssessmentRecord,
  RiskAssessmentStore,
  RiskAssessmentTransaction,
} from '../../domain/safety/risk-assessments.js';
import type { RiskAssessment } from '../../domain/safety/risk-assessment.js';
import type { MedicineRiskCheckResult } from '../../domain/services/risk-model.js';

/** Prisma's `check_type` column is a free string; the domain narrows it. */
function asCheckType(value: string): 'static' | 'llm' {
  return value === 'llm' ? 'llm' : 'static';
}

function isLucentTransaction(
  tx: RiskAssessmentTransaction,
): tx is LucentTransaction {
  return tx != null && typeof tx === 'object' && 'orm' in tx;
}

function asRiskResult(
  value: MedicineRiskCheckRecord['result'],
): MedicineRiskCheckResult {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return {
      overallRiskLevel: 'safe',
      overallRiskScore: 0,
      currentMedicineCount: 0,
      checkedMedicineCount: 0,
      findings: [],
      coverageIssues: [],
      redFlags: [],
    };
  }
  const record = value as Record<string, unknown>;
  return {
    overallRiskLevel:
      record['overallRiskLevel'] === 'caution' ||
      record['overallRiskLevel'] === 'risk' ||
      record['overallRiskLevel'] === 'danger'
        ? record['overallRiskLevel']
        : 'safe',
    overallRiskScore:
      typeof record['overallRiskScore'] === 'number'
        ? record['overallRiskScore']
        : 0,
    currentMedicineCount:
      typeof record['currentMedicineCount'] === 'number'
        ? record['currentMedicineCount']
        : 0,
    checkedMedicineCount:
      typeof record['checkedMedicineCount'] === 'number'
        ? record['checkedMedicineCount']
        : 0,
    findings: Array.isArray(record['findings'])
      ? (record['findings'] as MedicineRiskCheckResult['findings'])
      : [],
    coverageIssues: Array.isArray(record['coverageIssues'])
      ? (record['coverageIssues'] as MedicineRiskCheckResult['coverageIssues'])
      : [],
    redFlags: Array.isArray(record['redFlags'])
      ? (record['redFlags'] as MedicineRiskCheckResult['redFlags'])
      : [],
    ...(typeof record['overallRecommendation'] === 'string'
      ? { overallRecommendation: record['overallRecommendation'] }
      : {}),
  };
}

/**
 * Prisma-backed implementation of the `RiskAssessment` aggregate store
 * (`domain/safety/risk-assessments.ts`).
 *
 * ## Write side only
 *
 * ADR-0024 §4: one repository per aggregate root, load/save for writes. The
 * read path (`GET risk-check` latest records) keeps using
 * `MEDICINE_RISK_RECORDS` — that is a read-model port, not this store. The
 * write method that used to live on the read port (`upsertRecord`) is gone from
 * the port definition, so the two-track write cannot come back by accident.
 *
 * ## Transaction
 *
 * `save` accepts the caller's Prisma transaction client so an aggregate write
 * and an outbox append can share one transaction. The domain declares the
 * handle as opaque (`RiskAssessmentTransaction`); it is narrowed to
 * `LucentTransaction` right here, which keeps Prisma out of `domain/`.
 *
 * Upsert follows the table's `@@unique([userId, checkType])`: a user has at most
 * one static and one LLM assessment, so "save" means "replace the current one".
 * The aggregate itself is immutable after completion — there is deliberately no
 * partial-update path.
 */
@Injectable()
export class PrismaRiskAssessmentStore implements RiskAssessmentStore {
  constructor(private readonly prisma: PrismaService) {}

  async save(
    assessment: RiskAssessment,
    tx?: RiskAssessmentTransaction,
  ): Promise<RiskAssessmentRecord> {
    const records = isLucentTransaction(tx)
      ? tx.orm.public.MedicineRiskCheckRecord
      : this.prisma.orm.MedicineRiskCheckRecord;
    const payload = {
      result: toJsonValue(assessment.result),
      riskScore: assessment.riskScore,
      riskLevel: assessment.riskLevel,
    };

    const row = await records.upsert({
      conflictOn: ['userId', 'checkType'],
      create: {
        userId: assessment.userId,
        checkType: assessment.checkType,
        ...payload,
        isStale: false,
      },
      update: { ...payload, isStale: false },
    });

    return toRecord(row);
  }

  async findByUser(userId: string): Promise<RiskAssessmentRecord[]> {
    const rows = await this.prisma.orm.MedicineRiskCheckRecord.where({
      userId,
    })
      .orderBy((row) => row.updatedAt.desc())
      .all();
    return rows.map(toRecord);
  }
}

function toRecord(row: MedicineRiskCheckRecord): RiskAssessmentRecord {
  return {
    id: row.id,
    result: asRiskResult(row.result),
    userId: row.userId,
    checkType: asCheckType(row.checkType),
    riskScore: row.riskScore,
    riskLevel: row.riskLevel,
    isStale: row.isStale,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
