import type {
  DomainFailureCode,
  DomainFailureKind,
} from '../../../../common/result/domain-failure.js';
import {
  HTTP_STATUS_BAD_REQUEST,
  HTTP_STATUS_FORBIDDEN,
  HTTP_STATUS_GATEWAY_TIMEOUT,
  HTTP_STATUS_INTERNAL_SERVER_ERROR,
  HTTP_STATUS_NOT_FOUND,
  HTTP_STATUS_REQUEST_TIMEOUT,
  HTTP_STATUS_TOO_MANY_REQUESTS,
  HTTP_STATUS_UNAUTHORIZED,
  HTTP_STATUS_UNPROCESSABLE_ENTITY,
} from '../../../../common/constants/http-status.js';

/** A provider failure normalized into a domain-level dependency failure. */
export interface ProviderFailure {
  code: DomainFailureCode;
  kind: DomainFailureKind;
  /**
   * Log-only explanation. Never sent to the client: outbound `detail` comes
   * from the `ProblemCatalog` bilingual registry, and passing a hardcoded
   * sentence here used to override it (see `services/domain-failure.ts`).
   */
  detail: string;
  retryable: boolean;
}

/**
 * Classifies an exception raised by an upstream LLM provider.
 *
 * The assistant talks to a model gateway through LangChain, so a model that
 * has been retired or exhausted its quota arrives as an ordinary thrown error
 * carrying an HTTP `status` — indistinguishable, at the transport boundary,
 * from a bug in our own code. Normalizing it here is what lets the client show
 * "the model is unavailable" instead of a blanket "this reply did not
 * complete", which is the difference between a diagnosable outage and an
 * unexplained one.
 *
 * Returns null for anything that is not recognizably a provider error, so
 * unrelated exceptions keep propagating to the generic handler.
 *
 * Only the HTTP status is surfaced (never the provider's response body, which
 * can echo request content); status `401`/`403` are treated as retryable
 * because they mean *our* credentials/quota need attention, not that replaying
 * the user's request could fix it — the client should offer a retry once the
 * operator resolves it.
 */
export function classifyProviderFailure(
  error: unknown,
): ProviderFailure | null {
  if (error == null || typeof error !== 'object') return null;

  const source = (error as { providerSource?: unknown }).providerSource;
  if (source === 'user') {
    return classifyUserModelFailure(error);
  }

  const status = extractStatus(error);
  if (status == null) return null;

  if (status === HTTP_STATUS_TOO_MANY_REQUESTS) {
    return {
      code: 'DEPENDENCY_UNAVAILABLE',
      kind: 'dependency',
      detail: 'The assistant model is rate limited. Please try again shortly.',
      retryable: true,
    };
  }
  if (
    status === HTTP_STATUS_REQUEST_TIMEOUT ||
    status === HTTP_STATUS_GATEWAY_TIMEOUT
  ) {
    return {
      code: 'DEPENDENCY_TIMEOUT',
      kind: 'dependency',
      detail: 'The assistant model did not respond in time.',
      retryable: true,
    };
  }
  if (status >= HTTP_STATUS_INTERNAL_SERVER_ERROR) {
    return {
      code: 'DEPENDENCY_BAD_GATEWAY',
      kind: 'dependency',
      detail: 'The assistant model is temporarily unavailable.',
      retryable: true,
    };
  }
  if (
    status === HTTP_STATUS_BAD_REQUEST ||
    status === HTTP_STATUS_NOT_FOUND ||
    status === HTTP_STATUS_UNPROCESSABLE_ENTITY
  ) {
    // Model id retired, or the request is rejected as permanently invalid.
    // Retrying an identical request cannot help.
    return {
      code: 'DEPENDENCY_UNAVAILABLE',
      kind: 'dependency',
      detail:
        'The assistant model rejected the request. It may be misconfigured or no longer available.',
      retryable: false,
    };
  }
  if (status === HTTP_STATUS_UNAUTHORIZED || status === HTTP_STATUS_FORBIDDEN) {
    // Credentials or quota: an operator problem, not a transport blip. Kept
    // retryable so the user is offered recovery, and reported distinctly from
    // a generic server error so the cause is visible in diagnostics.
    return {
      code: 'DEPENDENCY_UNAVAILABLE',
      kind: 'dependency',
      detail:
        'The assistant model rejected our credentials or exhausted its quota.',
      retryable: true,
    };
  }

  return null;
}

/** User-configured model failures point at configuration/retry semantics. */
function classifyUserModelFailure(error: object): ProviderFailure {
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : '';
  const message = rawMessage.toLowerCase();
  const status =
    extractStatus(error) ??
    (error as { upstreamStatus?: unknown }).upstreamStatus;
  const statusCode = typeof status === 'number' ? status : null;

  if (
    /context length|context_length|maximum context|too many tokens|context window|token limit/u.test(
      message,
    )
  ) {
    return {
      code: 'MODEL_CONTEXT_EXCEEDED',
      kind: 'validation',
      detail:
        'User model rejected the request because the context window was exceeded.',
      retryable: false,
    };
  }
  if (
    /reasoning[_ ]?effort|thinking level|unsupported reasoning|invalid reasoning/u.test(
      message,
    )
  ) {
    return {
      code: 'MODEL_REASONING_UNSUPPORTED',
      kind: 'validation',
      detail: 'User model rejected the requested reasoning effort.',
      retryable: false,
    };
  }
  if (
    /image/u.test(message) &&
    /(not support|unsupported|not accept|invalid)|does not support/u.test(
      message,
    )
  ) {
    return {
      code: 'MODEL_INPUT_UNSUPPORTED',
      kind: 'validation',
      detail: 'User model rejected image input.',
      retryable: false,
    };
  }
  if (/outbound target blocked|endpoint blocked/u.test(message)) {
    return {
      code: 'MODEL_ENDPOINT_BLOCKED',
      kind: 'validation',
      detail: 'User model endpoint was blocked by the outbound guard.',
      retryable: false,
    };
  }
  if (statusCode === 401 || statusCode === 403) {
    return {
      code: 'MODEL_AUTH_REJECTED',
      kind: 'authorization',
      detail: 'User model credential was rejected or revoked.',
      retryable: false,
    };
  }
  if (statusCode === 429) {
    return {
      code: 'MODEL_RATE_LIMITED',
      kind: 'rate_limited',
      detail: 'User model provider rate-limited the request.',
      retryable: true,
    };
  }
  if (
    statusCode === 408 ||
    statusCode === 504 ||
    /timeout|timed out|abort/u.test(message)
  ) {
    return {
      code: 'MODEL_UPSTREAM_TIMEOUT',
      kind: 'dependency',
      detail: 'User model request timed out.',
      retryable: true,
    };
  }
  if (statusCode != null && statusCode >= 500) {
    return {
      code: 'MODEL_UPSTREAM_UNAVAILABLE',
      kind: 'dependency',
      detail: 'User model upstream is temporarily unavailable.',
      retryable: true,
    };
  }
  if (
    statusCode === 400 ||
    statusCode === 404 ||
    statusCode === 422 ||
    /model.*not found|does not exist|unsupported parameter/u.test(message)
  ) {
    return {
      code: 'MODEL_REQUEST_REJECTED',
      kind: 'validation',
      detail: 'User model rejected the request or model id.',
      retryable: false,
    };
  }
  return {
    code: 'MODEL_UPSTREAM_UNAVAILABLE',
    kind: 'dependency',
    detail: 'User model request failed.',
    retryable: true,
  };
}

/** Reads the HTTP status off the shapes LangChain/OpenAI clients throw. */
function extractStatus(error: object): number | null {
  const direct = (error as { status?: unknown }).status;
  if (typeof direct === 'number') return direct;

  const upstreamStatus = (error as { upstreamStatus?: unknown }).upstreamStatus;
  if (typeof upstreamStatus === 'number') return upstreamStatus;

  const fromResponse = (error as { response?: { status?: unknown } }).response
    ?.status;
  if (typeof fromResponse === 'number') return fromResponse;

  const statusCode = (error as { statusCode?: unknown }).statusCode;
  if (typeof statusCode === 'number') return statusCode;

  if (error instanceof Error) {
    const match =
      /(?:status[=: ]+|HTTP\s+)(\d{3})\b/iu.exec(error.message) ??
      /\((\d{3})\)/u.exec(error.message);
    if (match?.[1] != null) return Number(match[1]);
  }

  return null;
}
