import type { ProblemCode } from './problem-catalog.js';

/**
 * HTTP status → default problem code.
 *
 * This is the mapping an unmapped or mismatched `code` falls back to: a client
 * that only reads `status` still gets a documented, stable `code`. It lives here
 * rather than inside the HTTP filter because two emitters need it — the REST
 * error path (`api-exception.filter.ts`) and the SSE error event
 * (`sse/sse-problem-details.ts`) — and a second hand-kept copy of the same nine
 * rows is exactly how the two paths drift apart.
 *
 * Only statuses with a *specific* meaning appear here. The remainder is decided
 * by each caller's own default (see the note on `unmapped` below), because the
 * two transports disagree on what an unlisted 4xx means.
 */
export const PROBLEM_CODE_BY_STATUS = {
  400: 'VALIDATION_FAILED',
  401: 'AUTH_REQUIRED',
  403: 'FORBIDDEN',
  404: 'RESOURCE_NOT_FOUND',
  409: 'RESOURCE_CONFLICT',
  429: 'RATE_LIMITED',
  502: 'DEPENDENCY_BAD_GATEWAY',
  503: 'DEPENDENCY_UNAVAILABLE',
  504: 'DEPENDENCY_TIMEOUT',
} as const satisfies Record<number, ProblemCode>;

/**
 * Look up the fallback for one status, `undefined` when the status has no
 * specific meaning. The cast is the point: the constant is a closed literal
 * type, and callers must treat a missing entry as `undefined` rather than
 * assume the index signature is exhaustive.
 */
export function problemCodeForStatus(status: number): ProblemCode | undefined {
  return (PROBLEM_CODE_BY_STATUS as Record<number, ProblemCode>)[status];
}

/**
 * What an unmapped status becomes, per transport:
 *
 * - HTTP filter: `INTERNAL_ERROR` — an unlisted status from application code is
 *   a defect, and reporting it as a validation failure would hide that.
 * - SSE: `INTERNAL_ERROR` for 5xx, `VALIDATION_FAILED` otherwise, because an
 *   error event carries no HTTP status for the client to fall back on.
 */
export const PROBLEM_CODE_UNMAPPED = {
  http: 'INTERNAL_ERROR',
  sseServerError: 'INTERNAL_ERROR',
  sseClientError: 'VALIDATION_FAILED',
} as const satisfies Record<string, ProblemCode>;
