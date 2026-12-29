import type {
  JsonValue,
  UserReminder,
  UserReminderDelivery,
} from '../../../../common/contracts/prisma.js';

export type ReminderEntryRecord = Omit<
  Pick<
    UserReminder,
    | 'id'
    | 'userId'
    | 'currentMedicineId'
    | 'label'
    | 'scheduledHour'
    | 'scheduledMinute'
    | 'daysOfWeek'
    | 'startDate'
    | 'endDate'
    | 'isActive'
    | 'note'
    | 'deletedAt'
    | 'createdAt'
    | 'updatedAt'
  >,
  'startDate' | 'endDate'
> & {
  startDate: Date | null;
  endDate: Date | null;
};

export type ReminderDeliveryRecord = Pick<
  UserReminderDelivery,
  | 'id'
  | 'reminderId'
  | 'deviceId'
  | 'channel'
  | 'status'
  | 'scheduledFor'
  | 'deliveredAt'
  | 'errorMessage'
  | 'createdAt'
>;

export type OwnedMedicineReminderRecord = Pick<UserReminder, 'userId'> & {
  startDate: Date | null;
  endDate: Date | null;
};

export type ReminderCreate = Pick<
  UserReminder,
  | 'userId'
  | 'currentMedicineId'
  | 'label'
  | 'scheduledHour'
  | 'scheduledMinute'
  | 'isActive'
  | 'note'
> & {
  daysOfWeek: JsonValue;
  startDate: Date | null;
  endDate: Date | null;
};

export type ReminderUpdate = Partial<
  Pick<
    ReminderCreate,
    | 'currentMedicineId'
    | 'label'
    | 'scheduledHour'
    | 'scheduledMinute'
    | 'daysOfWeek'
    | 'startDate'
    | 'endDate'
    | 'isActive'
    | 'note'
  >
> & {
  deletedAt?: Date | null;
};

export interface ReminderDeliveryFilter {
  userId: string;
  scheduledFrom?: Date;
  scheduledTo?: Date;
}

export type ReminderGroupShared = Pick<
  ReminderCreate,
  | 'currentMedicineId'
  | 'label'
  | 'daysOfWeek'
  | 'startDate'
  | 'endDate'
  | 'isActive'
  | 'note'
>;

export interface ReminderGroupUpsert {
  userId: string;
  currentMedicineId: string;
  incomingIds: string[];
  shared: ReminderGroupShared;
  creates: ReminderCreate[];
  slots: ReadonlyArray<{
    id: string | null;
    scheduledHour: number;
    scheduledMinute: number;
  }>;
  deletedAt: Date;
}
