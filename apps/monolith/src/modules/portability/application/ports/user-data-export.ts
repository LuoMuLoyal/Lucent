import type { ContextResponseData } from '../../../context/index.js';
import type { RecordItem } from '../../../record/index.js';
import type { ReminderEntryItemDto } from '../../../reminder/index.js';
import type { UserSettingsDataDto } from '../../../settings/index.js';

/** Safe account fields included in a portability export. */
export interface PortableAccount {
  id: string;
  email: string | null;
  nickname: string | null;
  avatar: string | null;
  status: string;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One dose log with JSON-ready dates. */
export interface PortableDoseLog {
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
  takenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One health-event check-in with a date-only calendar day. */
export interface PortableHealthEventCheckIn {
  id: string;
  date: string;
  outcome: string;
  createdAt: string;
  updatedAt: string;
}

/** A health event with its check-in history. */
export interface PortableHealthEvent {
  id: string;
  title: string;
  kind: string;
  status: string;
  startedAt: string;
  endedAt: string | null;
  outcome: string | null;
  reasonRecordId: string | null;
  currentMedicineIds: string[];
  checkIns: PortableHealthEventCheckIn[];
}

/** Top-level portable health-data export (`GET /user/portability`). */
export interface UserDataExport {
  schemaVersion: number;
  exportedAt: string;
  account: PortableAccount;
  healthContext: ContextResponseData;
  dailyRecords: RecordItem[];
  reminders: ReminderEntryItemDto[];
  doseLogs: PortableDoseLog[];
  healthEvents: PortableHealthEvent[];
  settings: UserSettingsDataDto;
}
