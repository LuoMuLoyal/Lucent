import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Cycles } from '../../domain/cycle/events.js';
import { cycleNotFound } from '../services/domain-failures.js';

@Injectable()
export class DeleteCycle {
  constructor(private readonly cycles: Cycles) {}

  execute(userId: string, id: string): ResultAsync<void, DomainFailure> {
    return fromPromise(this.cycles.delete(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'cycle delete failed'),
    ).andThen((deleted) =>
      deleted ? okAsync(undefined) : errAsync(cycleNotFound()),
    );
  }
}
