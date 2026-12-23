import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  isValidHabitTarget,
  normalizeHabitName,
} from '../../domain/habit/habit.js';
import { Habits } from '../../domain/habit/events.js';
import { toHabitView, type HabitView } from '../read_models/habit.js';
import { habitInvalid } from '../services/domain-failures.js';

export interface CreateHabitInput {
  name: string;
  targetPerDay?: number | undefined;
  active?: boolean | undefined;
}

@Injectable()
export class CreateHabit {
  constructor(private readonly habits: Habits) {}

  execute(
    userId: string,
    input: CreateHabitInput,
  ): ResultAsync<HabitView, DomainFailure> {
    const name = normalizeHabitName(input.name);
    const target = input.targetPerDay ?? 1;
    if (name == null || !isValidHabitTarget(target)) {
      return errAsync(habitInvalid());
    }
    return fromPromise(
      this.habits.create(userId, {
        name,
        targetPerDay: target,
        active: input.active ?? true,
      }),
      (error) => mapUnknownToDependencyFailure(error, 'habit create failed'),
    ).map(toHabitView);
  }
}
