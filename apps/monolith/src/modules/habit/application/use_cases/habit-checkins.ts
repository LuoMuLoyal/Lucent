import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { parseDateOnly } from '../../../../common/index.js';
import {
  HABIT_MAX_CHECKIN_LIMIT,
  isValidHabitCount,
  isValidHabitRange,
} from '../../domain/habit/habit.js';
import { Habits } from '../../domain/habit/events.js';
import {
  toHabitCheckinView,
  type HabitCheckinView,
} from '../read_models/habit.js';
import { habitInvalid, habitNotFound } from '../services/domain-failures.js';

@Injectable()
export class ListHabitCheckins {
  constructor(private readonly habits: Habits) {}

  execute(
    userId: string,
    from: string,
    to: string,
    limit?: number,
  ): ResultAsync<{ items: HabitCheckinView[]; total: number }, DomainFailure> {
    const fromDate = parseDateOnly(from);
    const toDate = parseDateOnly(to);
    const value = limit ?? HABIT_MAX_CHECKIN_LIMIT;
    if (
      !isValidHabitRange(fromDate, toDate) ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > HABIT_MAX_CHECKIN_LIMIT
    ) {
      return errAsync(habitInvalid());
    }
    return fromPromise(
      this.habits.listCheckins({
        userId,
        from: fromDate,
        to: toDate,
        limit: value,
      }),
      (error) =>
        mapUnknownToDependencyFailure(error, 'habit checkin list failed'),
    ).map((result) => ({
      items: result.items.map(toHabitCheckinView),
      total: result.total,
    }));
  }
}

@Injectable()
export class SaveHabitCheckin {
  constructor(private readonly habits: Habits) {}

  execute(
    userId: string,
    habitId: string,
    date: string,
    count: number,
  ): ResultAsync<HabitCheckinView, DomainFailure> {
    if (!isValidHabitCount(count)) return errAsync(habitInvalid());
    const day = parseDateOnly(date);
    return fromPromise(
      this.habits.upsertCheckin(userId, habitId, day, count),
      (error) =>
        mapUnknownToDependencyFailure(error, 'habit checkin save failed'),
    ).andThen((saved) =>
      saved == null
        ? errAsync(habitNotFound())
        : okAsync(toHabitCheckinView(saved)),
    );
  }
}

@Injectable()
export class DeleteHabitCheckin {
  constructor(private readonly habits: Habits) {}

  execute(
    userId: string,
    habitId: string,
    date: string,
  ): ResultAsync<void, DomainFailure> {
    const day = parseDateOnly(date);
    return fromPromise(
      this.habits.deleteCheckin(userId, habitId, day),
      (error) =>
        mapUnknownToDependencyFailure(error, 'habit checkin delete failed'),
    ).andThen((deleted) =>
      deleted ? okAsync(undefined) : errAsync(habitNotFound()),
    );
  }
}
