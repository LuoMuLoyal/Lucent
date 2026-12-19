import { Injectable } from '@nestjs/common';
import {
  fromPromise,
  mapUnknownToDependencyFailure,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { parseDateOnly } from '../../../../common/index.js';
import { Labs } from '../../domain/labs/reports.js';
import type { LabReportView } from '../read_models/lab.js';
import { toLabReportView } from '../read_models/lab.js';
import {
  normalizeLabResults,
  type LabResultInput,
} from '../services/lab-input.js';

export interface CreateLabInput {
  title: string;
  type?: string | null | undefined;
  lab?: string | null | undefined;
  occurredAt: string;
  note?: string | null | undefined;
  source?: string | null | undefined;
  results?: LabResultInput[] | undefined;
}

@Injectable()
export class CreateLab {
  constructor(private readonly labs: Labs) {}

  execute(
    userId: string,
    input: CreateLabInput,
  ): ResultAsync<LabReportView, DomainFailure> {
    const occurredAt = parseDateOnly(input.occurredAt);
    return fromPromise(
      this.labs.create(userId, {
        title: input.title,
        type: input.type ?? null,
        lab: input.lab ?? null,
        occurredAt,
        note: input.note ?? null,
        source: input.source ?? 'manual',
        results: normalizeLabResults(input.results),
      }),
      (error) => mapUnknownToDependencyFailure(error, 'lab create failed'),
    ).map(toLabReportView);
  }
}
