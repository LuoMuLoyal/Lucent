import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Labs } from '../../domain/labs/reports.js';
import { labNotFound } from '../services/domain-failures.js';

@Injectable()
export class DeleteLab {
  constructor(private readonly labs: Labs) {}

  execute(userId: string, id: string): ResultAsync<void, DomainFailure> {
    return fromPromise(this.labs.delete(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'lab delete failed'),
    ).andThen((deleted) =>
      deleted ? okAsync(undefined) : errAsync(labNotFound()),
    );
  }
}
