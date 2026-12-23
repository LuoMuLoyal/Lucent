import {
  createDomainFailure,
  type DomainFailure,
} from '../../../../common/result/index.js';

export function habitNotFound(): DomainFailure {
  return createDomainFailure({ kind: 'not_found', code: 'RESOURCE_NOT_FOUND' });
}

export function habitInvalid(): DomainFailure {
  return createDomainFailure({ kind: 'validation', code: 'VALIDATION_FAILED' });
}
