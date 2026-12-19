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
import type { LabReportPatch } from '../../domain/labs/reports.js';
import { Labs } from '../../domain/labs/reports.js';
import type { LabReportView } from '../read_models/lab.js';
import { toLabReportView } from '../read_models/lab.js';
import {
  normalizeLabResults,
  type LabResultInput,
} from '../services/lab-input.js';
import { labNotFound } from '../services/domain-failures.js';

export interface UpdateLabInput {
  title?: string | undefined;
  type?: string | null | undefined;
  lab?: string | null | undefined;
  occurredAt?: string | undefined;
  note?: string | null | undefined;
  source?: string | null | undefined;
  results?: LabResultInput[] | undefined;
}

@Injectable()
export class UpdateLab {
  constructor(private readonly labs: Labs) {}

  execute(
    userId: string,
    id: string,
    input: UpdateLabInput,
  ): ResultAsync<LabReportView, DomainFailure> {
    const patch: LabReportPatch = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.type !== undefined) patch.type = input.type;
    if (input.lab !== undefined) patch.lab = input.lab;
    if (input.occurredAt !== undefined) {
      patch.occurredAt = parseDateOnly(input.occurredAt);
    }
    if (input.note !== undefined) patch.note = input.note;
    if (input.source !== undefined) patch.source = input.source;
    const results =
      input.results === undefined
        ? undefined
        : normalizeLabResults(input.results);
    return fromPromise(this.labs.update(userId, id, patch, results), (error) =>
      mapUnknownToDependencyFailure(error, 'lab update failed'),
    ).andThen((report) =>
      report == null
        ? errAsync(labNotFound())
        : okAsync(toLabReportView(report)),
    );
  }
}
