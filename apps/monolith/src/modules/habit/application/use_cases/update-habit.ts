import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import {
  isValidHabitTarget,
  normalizeHabitName,
} from '../../domain/habit/habit.js';
import { Habits, type HabitPatch } from '../../domain/habit/events.js';
import { toHabitView, type HabitView } from '../read_models/habit.js';
import { habitInvalid, habitNotFound } from '../services/domain-failures.js';

export interface UpdateHabitInput {
  name?: string | undefined;
  targetPerDay?: number | undefined;
  active?: boolean | undefined;
}

@Injectable()
export class UpdateHabit {
  constructor(private readonly habits: Habits) {}

  execute(
    userId: string,
    id: string,
    input: UpdateHabitInput,
  ): ResultAsync<HabitView, DomainFailure> {
    const patch: HabitPatch = {};
    if (input.name !== undefined) {
      const name = normalizeHabitName(input.name);
      if (name == null) return errAsync(habitInvalid());
      patch.name = name;
    }
    if (input.targetPerDay !== undefined) {
      if (!isValidHabitTarget(input.targetPerDay)) {
        return errAsync(habitInvalid());
      }
      patch.targetPerDay = input.targetPerDay;
    }
    if (input.active !== undefined) patch.active = input.active;
    return fromPromise(this.habits.update(userId, id, patch), (error) =>
      mapUnknownToDependencyFailure(error, 'habit update failed'),
    ).andThen((habit) =>
      habit == null ? errAsync(habitNotFound()) : okAsync(toHabitView(habit)),
    );
  }
}
