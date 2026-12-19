import {
  createDomainFailure,
  type DomainFailure,
} from '../../../../common/result/index.js';

export function cycleNotFound(): DomainFailure {
  return createDomainFailure({ kind: 'not_found', code: 'RESOURCE_NOT_FOUND' });
}

export function cycleInvalid(): DomainFailure {
  return createDomainFailure({ kind: 'validation', code: 'VALIDATION_FAILED' });
}
