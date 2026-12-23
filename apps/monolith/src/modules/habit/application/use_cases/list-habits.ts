import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  HABIT_DEFAULT_LIMIT,
  HABIT_MAX_LIMIT,
} from '../../domain/habit/habit.js';
import { Habits } from '../../domain/habit/events.js';
import { toHabitView, type HabitView } from '../read_models/habit.js';
import { habitInvalid } from '../services/domain-failures.js';

@Injectable()
export class ListHabits {
  constructor(private readonly habits: Habits) {}

  execute(
    userId: string,
    active?: boolean,
    limit?: number,
  ): ResultAsync<{ items: HabitView[]; total: number }, DomainFailure> {
    const value = limit ?? HABIT_DEFAULT_LIMIT;
    if (!Number.isInteger(value) || value < 1 || value > HABIT_MAX_LIMIT) {
      return errAsync(habitInvalid());
    }
    return fromPromise(
      this.habits.list({ userId, active, limit: value }),
      (error) => mapUnknownToDependencyFailure(error, 'habit list failed'),
    ).map((result) => ({
      items: result.items.map(toHabitView),
      total: result.total,
    }));
  }
}
