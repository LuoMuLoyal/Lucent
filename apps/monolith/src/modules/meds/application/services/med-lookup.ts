import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  errAsync,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { IUserContextReader } from '../../../context/index.js';

export interface MedBrief {
  id: string;
  name: string;
  strength: string | null;
  current: boolean;
}

export function medNotFound(): DomainFailure {
  return createDomainFailure({ kind: 'not_found', code: 'RESOURCE_NOT_FOUND' });
}

export function medInvalid(): DomainFailure {
  return createDomainFailure({ kind: 'validation', code: 'VALIDATION_FAILED' });
}

/**
 * Meds application lookup via the published context reader port (ADR-0009).
 * Cross-user or missing medicine ids collapse to RESOURCE_NOT_FOUND.
 */
@Injectable()
export class MedLookup {
  constructor(private readonly context: IUserContextReader) {}

  listCurrent(userId: string): ResultAsync<MedBrief[], DomainFailure> {
    return this.context.getForUser(userId).andThen((snapshot) =>
      okAsync(
        snapshot.currentMedicines.map((medicine) => ({
          id: medicine.id,
          name: medicine.displayName,
          strength: medicine.strengthText,
          current: true,
        })),
      ),
    );
  }

  requireMedicine(
    userId: string,
    medId: string,
  ): ResultAsync<MedBrief, DomainFailure> {
    return this.context.getForUser(userId).andThen((snapshot) => {
      const current = snapshot.currentMedicines.find(
        (medicine) => medicine.id === medId,
      );
      if (current != null) {
        return okAsync({
          id: current.id,
          name: current.displayName,
          strength: current.strengthText,
          current: true,
        });
      }
      const archived = snapshot.archivedMedicines.find(
        (medicine) => medicine.id === medId,
      );
      if (archived != null) {
        return okAsync({
          id: archived.id,
          name: archived.displayName,
          strength: archived.strengthText,
          current: false,
        });
      }
      return errAsync(medNotFound());
    });
  }
}
