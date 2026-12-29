import { Injectable } from '@nestjs/common';
import {
  dateOnlyFromDbOrNull,
  PrismaService,
} from '../../../../prisma/index.js';
import type { MedicineRiskCheckRecord } from '../../../../common/contracts/prisma.js';
import {
  type MedicineRiskCheckRecordRow,
  type MedicineRiskCheckType,
  type ReminderEntryRow,
  type MedicineRiskRecordsPort,
  type UserContext,
} from '../../application/ports/risk-records.js';

/** Prisma's `check_type` column is a free string; the port narrows it. */
function asCheckType(value: string): MedicineRiskCheckType {
  return value === 'llm' ? 'llm' : 'static';
}

function toRecordRow(row: MedicineRiskCheckRecord): MedicineRiskCheckRecordRow {
  return {
    checkType: asCheckType(row.checkType),
    result: row.result,
    riskScore: row.riskScore,
    riskLevel: row.riskLevel,
    isStale: row.isStale,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Prisma-backed implementation of the medicine risk-records port
 * (`application/ports/risk-records.ts`): risk-check record CRUD plus the user
 * health snapshot and reminder rows the risk-check use case consumes.
 */
@Injectable()
export class MedicineRiskRecordsStore implements MedicineRiskRecordsPort {
  constructor(private readonly prisma: PrismaService) {}

  async listRecords(userId: string): Promise<MedicineRiskCheckRecordRow[]> {
    const rows = await this.prisma.orm.MedicineRiskCheckRecord.where({
      userId,
    }).all();
    return rows.map(toRecordRow);
  }

  async markAllStale(userId: string): Promise<void> {
    await this.prisma.orm.MedicineRiskCheckRecord.where({
      userId,
    }).updateAndCount({ isStale: true });
  }

  async loadContext(
    userId: string,
    limit: number,
  ): Promise<UserContext | null> {
    const user = await this.prisma.orm.User.where({
      id: userId,
      deletedAt: null,
    })
      .include('allergies', (allergies) =>
        allergies
          .where({ isActive: true })
          .orderBy((allergy) => allergy.updatedAt.desc())
          .limit(limit),
      )
      .include('conditions', (conditions) =>
        conditions
          .where({ status: 'active' })
          .orderBy((condition) => condition.updatedAt.desc())
          .limit(limit),
      )
      .include('currentMedicines', (medicines) =>
        medicines
          .where({ isCurrent: true })
          .orderBy((medicine) => medicine.updatedAt.desc())
          .limit(limit)
          .include('eventMedicines', (links) => links.select('eventId')),
      )
      .first();

    if (user == null) {
      return null;
    }

    return {
      allergies: user.allergies.map((allergy) => ({
        label: allergy.label,
        reaction: allergy.reaction,
        severity: allergy.severity,
        isActive: allergy.isActive,
      })),
      conditions: user.conditions.map((condition) => ({
        label: condition.label,
        status: condition.status,
      })),
      currentMedicines: user.currentMedicines.map((medicine) => ({
        id: medicine.id,
        source: medicine.source,
        sourceRefId: medicine.sourceRefId,
        displayName: medicine.displayName,
        startedAt: dateOnlyFromDbOrNull(medicine.startedAt),
        eventIds: medicine.eventMedicines.map((link) => link.eventId),
      })),
    };
  }

  async listReminders(userId: string): Promise<ReminderEntryRow[]> {
    const reminders = await this.prisma.orm.UserReminder.where({
      userId,
      isActive: true,
      deletedAt: null,
    })
      .orderBy([
        (row) => row.scheduledHour.asc(),
        (row) => row.scheduledMinute.asc(),
      ])
      .all();
    return reminders.map((reminder) => ({
      currentMedicineId: reminder.currentMedicineId,
      scheduledHour: reminder.scheduledHour,
      scheduledMinute: reminder.scheduledMinute,
      daysOfWeek: reminder.daysOfWeek,
      startDate: dateOnlyFromDbOrNull(reminder.startDate),
      endDate: dateOnlyFromDbOrNull(reminder.endDate),
    }));
  }
}
