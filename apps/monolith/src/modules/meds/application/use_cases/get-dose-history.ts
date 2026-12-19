import { Injectable } from '@nestjs/common';
import {
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { DoseLogEntryReaderPort } from '../../../dose/index.js';
import {
  buildDoseHistory,
  parseMonthRange,
  type DoseHistory,
} from '../../domain/meds/meds.js';
import { medInvalid } from '../services/med-lookup.js';

@Injectable()
export class GetDoseHistory {
  constructor(private readonly doseLogs: DoseLogEntryReaderPort) {}

  execute(
    userId: string,
    month: string,
  ): ResultAsync<DoseHistory, DomainFailure> {
    const range = parseMonthRange(month);
    if (range == null) return errAsync(medInvalid());
    return fromPromise(
      this.doseLogs.listFactsInRange(userId, range.start, range.end),
      (error) => mapUnknownToDependencyFailure(error, 'dose history failed'),
    ).map((facts) => buildDoseHistory(month, facts));
  }
}
