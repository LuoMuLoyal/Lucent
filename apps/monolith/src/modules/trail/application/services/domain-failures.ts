import {
  createDomainFailure,
  type DomainFailure,
} from '../../../../common/result/index.js';

/** 记录不存在或属于别人：统一 404，不泄漏存在性。 */
export function trailRecordNotFound(): DomainFailure {
  return createDomainFailure({ kind: 'not_found', code: 'RESOURCE_NOT_FOUND' });
}

/** 校验失败（轨迹点非法、记录不是 activity）。 */
export function trailValidationFailed(): DomainFailure {
  return createDomainFailure({ kind: 'validation', code: 'VALIDATION_FAILED' });
}
