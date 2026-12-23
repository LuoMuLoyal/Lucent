/**
 * The dose-log resource as the application layer knows it (ADR-0024 D2).
 *
 * The HTTP adapter's zod schemas are pinned to these types with
 * `satisfies z.ZodType<...>`, so the wire contract cannot drift from what the
 * application produces while the dependency only ever points inward.
 */

/** One dose log as returned by the API. */
export interface DoseLogResource {
  id: string;
  healthEventId: string | null;
  currentMedicineId: string | null;
  reminderId: string | null;
  status: string;
  scheduledFor: string;
  scheduledTime: string | null;
  doseText: string | null;
  note: string | null;
  source: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One page of dose logs for a date. */
export interface DoseLogListResource {
  items: DoseLogResource[];
  total: number;
}

/**
 * Create command (`POST /dose`).
 *
 * Keys admit explicit `undefined` because the request body is zod-inferred and
 * `exactOptionalPropertyTypes` treats `T | undefined` and an absent key as
 * different types; both mean "not supplied" here.
 */
export interface CreateDoseLogCommand {
  currentMedicineId?: string | undefined;
  reminderId?: string | undefined;
  healthEventId?: string | null | undefined;
  status: string;
  scheduledFor: string;
  scheduledTime?: string | undefined;
  doseText?: string | undefined;
  note?: string | undefined;
}

/** Idempotent mark command (`POST /dose/mark`). */
export interface MarkDoseLogCommand {
  currentMedicineId?: string | undefined;
  reminderId?: string | undefined;
  healthEventId?: string | null | undefined;
  status: string;
  scheduledFor: string;
  scheduledTime?: string | undefined;
  doseText?: string | null | undefined;
  note?: string | null | undefined;
}

/** Update command (`PATCH /dose/:id`). */
export interface UpdateDoseLogCommand {
  status?: string | undefined;
  doseText?: string | null | undefined;
  note?: string | null | undefined;
}

/**
 * One day's due-slot adherence statistics exposed by `GET /dose/stats`.
 *
 * Flattened ObservedMetric contract plus the explicit slot counts.
 */
export interface DoseSlotStatsResource {
  value: number | null;
  state: 'observed' | 'unknown';
  coverage: 'sufficient' | 'partial' | 'none';
  sources: Array<'manual' | 'health_platform' | 'reminder_plan' | 'derived'>;
  observedCount: number;
  expectedCount: number | null;
  takenCount: number;
  skippedCount: number;
  unconfirmedCount: number;
  overdueUnconfirmedCount: number;
  windowStart: string;
  windowEnd: string;
}

/** Application facade contract for the slot-stats read model. */
export interface DoseSlotStatsService {
  slotStats(userId: string, date: string): Promise<DoseSlotStatsResource>;
}
