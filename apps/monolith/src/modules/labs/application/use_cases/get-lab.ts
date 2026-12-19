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
import type { LabReportView } from '../read_models/lab.js';
import { toLabReportView } from '../read_models/lab.js';
import { labNotFound } from '../services/domain-failures.js';

@Injectable()
export class GetLab {
  constructor(private readonly labs: Labs) {}

  execute(
    userId: string,
    id: string,
  ): ResultAsync<LabReportView, DomainFailure> {
    return fromPromise(this.labs.find(userId, id), (error) =>
      mapUnknownToDependencyFailure(error, 'lab read failed'),
    ).andThen((report) =>
      report == null
        ? errAsync(labNotFound())
        : okAsync(toLabReportView(report)),
    );
  }
}
