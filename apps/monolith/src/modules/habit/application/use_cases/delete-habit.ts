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
import { habitNotFound } from '../services/domain-failures.js';

@Injectable()
export class DeleteHabit {
  constructor(private readonly habits: Habits) {}

  execute(userId: string, id: string): ResultAsync<void, DomainFailure> {
    return fromPromise(this.habits.delete(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'habit delete failed'),
    ).andThen((deleted) =>
      deleted ? okAsync(undefined) : errAsync(habitNotFound()),
    );
  }
}
