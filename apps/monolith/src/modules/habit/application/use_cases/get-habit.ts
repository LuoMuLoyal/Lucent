import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Habits } from '../../domain/habit/events.js';
import { toHabitView, type HabitView } from '../read_models/habit.js';
import { habitNotFound } from '../services/domain-failures.js';

@Injectable()
export class GetHabit {
  constructor(private readonly habits: Habits) {}

  execute(userId: string, id: string): ResultAsync<HabitView, DomainFailure> {
    return fromPromise(this.habits.find(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'habit read failed'),
    ).andThen((habit) =>
      habit == null ? errAsync(habitNotFound()) : okAsync(toHabitView(habit)),
    );
  }
}
