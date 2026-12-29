import { Injectable } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { buildProblemDetails, type ProblemDetails } from './problem-details.js';

/**
 * Machine-readable error-code registry (RFC 9457 Problem Details `code`).
 *
 * 本文件是全部稳定错误码的唯一事实源(与 ADR-0012 第 2 节对齐,该 ADR 定义传输契约,
 * 本文件落实现级注册表):
 * - code 一律 `SCREAMING_SNAKE_CASE`、不编码 HTTP status(允许多个 code 共享同一 status)。
 * - 每条目声明 HTTP status + i18n title/detail key + retryable 默认值;`build()` 是
 *   title/detail 的唯一 i18n 映射点(zh-CN / en 双语文案,支持 args 插值)。
 * - `ApiExceptionFilter` 的出站兜底语义:显式携带的 code 仅在「已登记且 status 匹配」
 *   (`matchesStatus`)时才采纳;否则按 status 回落默认码(400→VALIDATION_FAILED、
 *   401→AUTH_REQUIRED、403→FORBIDDEN、404→RESOURCE_NOT_FOUND、409→RESOURCE_CONFLICT、
 *   429→RATE_LIMITED、502/503/504→DEPENDENCY_*、其余→INTERNAL_ERROR)。未知异常一律
 *   INTERNAL_ERROR。行为断言见 `api-exception.target.spec.ts`。
 * - `DomainFailure`(common/result)的 `code` 与本注册表共用同一词汇;`toProblemDetails`
 *   对未登记 code 直接抛错(纯 helper 不变量),保证失败码未登记就无法出网。
 * - 新增码流程:本文件加条目 + `src/i18n/{zh-CN,en}/common.json` 补双语 key + 涉及 HTTP
 *   语义变化时 e2e 断言;删除或改 status 属 breaking change。
 *   (原 ADR-0017 追认内容并入此处:与 ADR-0012 对齐的注册表与回落规则属实现级约定,
 *   按代码同址裁决落本注释,不单独成 ADR。)
 */
const definitions = {
  AUTH_REQUIRED: {
    status: 401,
    titleKey: 'common.problem_auth_required_title',
    detailKey: 'common.problem_auth_required_detail',
    retryable: false,
  },
  AUTH_TOKEN_EXPIRED: {
    status: 401,
    titleKey: 'common.problem_auth_token_expired_title',
    detailKey: 'common.problem_auth_token_expired_detail',
    retryable: false,
  },
  AUTH_REFRESH_TOKEN_INVALID: {
    status: 401,
    titleKey: 'common.problem_auth_refresh_token_invalid_title',
    detailKey: 'common.problem_auth_refresh_token_invalid_detail',
    retryable: false,
  },
  AUTH_WRONG_PASSWORD: {
    status: 401,
    titleKey: 'common.problem_auth_wrong_password_title',
    detailKey: 'common.problem_auth_wrong_password_detail',
    retryable: false,
  },
  AUTH_PASSWORD_NOT_SET: {
    status: 401,
    titleKey: 'common.problem_auth_password_not_set_title',
    detailKey: 'common.problem_auth_password_not_set_detail',
    retryable: false,
  },
  AUTH_VERIFICATION_CODE_EXPIRED: {
    status: 400,
    titleKey: 'common.problem_auth_verification_code_expired_title',
    detailKey: 'common.problem_auth_verification_code_expired_detail',
    retryable: false,
  },
  AUTH_VERIFICATION_CODE_MISMATCH: {
    status: 400,
    titleKey: 'common.problem_auth_verification_code_mismatch_title',
    detailKey: 'common.problem_auth_verification_code_mismatch_detail',
    retryable: false,
  },
  AUTH_VERIFICATION_CODE_COOLDOWN: {
    status: 429,
    titleKey: 'common.problem_auth_verification_code_cooldown_title',
    detailKey: 'common.problem_auth_verification_code_cooldown_detail',
    retryable: true,
  },
  AUTH_CAPTCHA_REQUIRED: {
    status: 403,
    titleKey: 'common.problem_auth_captcha_required_title',
    detailKey: 'common.problem_auth_captcha_required_detail',
    retryable: true,
  },
  AUTH_CAPTCHA_INVALID: {
    status: 403,
    titleKey: 'common.problem_auth_captcha_invalid_title',
    detailKey: 'common.problem_auth_captcha_invalid_detail',
    retryable: true,
  },
  AUTH_OAUTH_STATE_INVALID: {
    status: 400,
    titleKey: 'common.problem_auth_oauth_state_invalid_title',
    detailKey: 'common.problem_auth_oauth_state_invalid_detail',
    retryable: false,
  },
  AUTH_OAUTH_FAILED: {
    status: 401,
    titleKey: 'common.problem_auth_oauth_failed_title',
    detailKey: 'common.problem_auth_oauth_failed_detail',
    retryable: false,
  },
  AUTH_EMAIL_IN_USE: {
    status: 409,
    titleKey: 'common.problem_auth_email_in_use_title',
    detailKey: 'common.problem_auth_email_in_use_detail',
    retryable: false,
  },
  AUTH_METHOD_DISABLED: {
    status: 503,
    titleKey: 'common.problem_auth_method_disabled_title',
    detailKey: 'common.problem_auth_method_disabled_detail',
    retryable: true,
  },
  AUTH_SESSION_NOT_FOUND: {
    status: 404,
    titleKey: 'common.problem_auth_session_not_found_title',
    detailKey: 'common.problem_auth_session_not_found_detail',
    retryable: false,
  },
  AUTH_SESSION_ACCESS_DENIED: {
    status: 403,
    titleKey: 'common.problem_auth_session_access_denied_title',
    detailKey: 'common.problem_auth_session_access_denied_detail',
    retryable: false,
  },
  FORBIDDEN: {
    status: 403,
    titleKey: 'common.problem_forbidden_title',
    detailKey: 'common.problem_forbidden_detail',
    retryable: false,
  },
  VALIDATION_FAILED: {
    status: 400,
    titleKey: 'common.problem_validation_failed_title',
    detailKey: 'common.problem_validation_failed_detail',
    retryable: false,
  },
  RESOURCE_NOT_FOUND: {
    status: 404,
    titleKey: 'common.problem_resource_not_found_title',
    detailKey: 'common.problem_resource_not_found_detail',
    retryable: false,
  },
  NOTIFICATION_NOT_FOUND: {
    status: 404,
    titleKey: 'common.problem_notification_not_found_title',
    detailKey: 'common.problem_notification_not_found_detail',
    retryable: false,
  },
  LEGAL_DOCUMENT_NOT_FOUND: {
    status: 404,
    titleKey: 'common.problem_legal_document_not_found_title',
    detailKey: 'common.problem_legal_document_not_found_detail',
    retryable: false,
  },
  SUGGESTION_NOT_FOUND: {
    status: 404,
    titleKey: 'common.problem_suggestion_not_found_title',
    detailKey: 'common.problem_suggestion_not_found_detail',
    retryable: false,
  },
  REPORT_SHARE_NOT_FOUND: {
    status: 404,
    titleKey: 'common.problem_report_share_not_found_title',
    detailKey: 'common.problem_report_share_not_found_detail',
    retryable: false,
  },
  RESOURCE_CONFLICT: {
    status: 409,
    titleKey: 'common.problem_resource_conflict_title',
    detailKey: 'common.problem_resource_conflict_detail',
    retryable: false,
  },
  RECORD_ALREADY_EXISTS: {
    status: 409,
    titleKey: 'common.problem_record_already_exists_title',
    detailKey: 'common.problem_record_already_exists_detail',
    retryable: false,
  },
  /**
   * The `surface` path segment is not one this backend knows.
   *
   * Split out of the generic `VALIDATION_FAILED` because a client sending an
   * unknown surface is running ahead of (or behind) this backend's surface
   * list, not sending a malformed request — the two warrant different client
   * reactions (downgrade/upgrade vs. fix the payload).
   */
  LAYOUT_SURFACE_UNKNOWN: {
    status: 400,
    titleKey: 'common.problem_layout_surface_unknown_title',
    detailKey: 'common.problem_layout_surface_unknown_detail',
    retryable: false,
  },
  /**
   * The layout document was written by a client whose format this backend
   * cannot store (older than `LAYOUT_SCHEMA_VERSION_MIN` or newer than
   * `LAYOUT_SCHEMA_VERSION_MAX`).
   *
   * 422 rather than 400: the request is well-formed, it just carries a
   * document shape this server refuses to hold. Neither clamping nor
   * downgrading is safe — a half-understood layout is worse than letting the
   * client fall back to its built-in defaults.
   */
  LAYOUT_SCHEMA_VERSION_UNSUPPORTED: {
    status: 422,
    titleKey: 'common.problem_layout_schema_version_unsupported_title',
    detailKey: 'common.problem_layout_schema_version_unsupported_detail',
    retryable: false,
  },
  /**
   * The surface exists (it is a stored layout target) but cannot be composed:
   * `tab` is the bottom bar, not a page, so a generated tree has nowhere
   * to mount.
   *
   * 400 rather than 404: the caller named a surface this backend has, it just
   * is not composable. A 404 would read like "unknown endpoint".
   */
  GENERATIVE_SURFACE_UNSUPPORTED: {
    status: 400,
    titleKey: 'common.problem_generative_surface_unsupported_title',
    detailKey: 'common.problem_generative_surface_unsupported_detail',
    retryable: false,
  },
  /**
   * The instruction is blank after trimming. Separate from the generic
   * `VALIDATION_FAILED` so the client can point at the input field rather than
   * showing a generic "invalid request".
   */
  GENERATIVE_PROMPT_EMPTY: {
    status: 400,
    titleKey: 'common.problem_generative_prompt_empty_title',
    detailKey: 'common.problem_generative_prompt_empty_detail',
    retryable: false,
  },
  /**
   * The instruction exceeds `GENERATIVE_PROMPT_MAX_LENGTH`.
   *
   * 422 rather than 400: the request is well-formed, it just carries more than
   * this feature is willing to send to a model (cost and latency both scale
   * with prompt length).
   */
  GENERATIVE_PROMPT_TOO_LONG: {
    status: 422,
    titleKey: 'common.problem_generative_prompt_too_long_title',
    detailKey: 'common.problem_generative_prompt_too_long_detail',
    retryable: false,
  },
  /**
   * The interaction round carried no renderer-to-agent messages.
   *
   * 422 rather than 400: the body parses, it just describes nothing to react to
   * — an action list of length zero cannot be answered.
   */
  GENERATIVE_TURN_EMPTY: {
    status: 422,
    titleKey: 'common.problem_generative_turn_empty_title',
    detailKey: 'common.problem_generative_turn_empty_detail',
    retryable: false,
  },
  /**
   * The interaction round carried more messages than one turn accepts.
   *
   * 422 rather than 400: a batch that large is well-formed but would cost more
   * than a single round is allowed to.
   */
  GENERATIVE_TURN_TOO_LARGE: {
    status: 422,
    titleKey: 'common.problem_generative_turn_too_large_title',
    detailKey: 'common.problem_generative_turn_too_large_detail',
    retryable: false,
  },
  /**
   * The interaction round carried no document.
   *
   * 422 rather than 400: the server is stateless, so a round without the document
   * cannot continue the surface the user is looking at. Composing a fresh one
   * instead would silently replace their screen.
   */
  GENERATIVE_DOCUMENT_EMPTY: {
    status: 422,
    titleKey: 'common.problem_generative_document_empty_title',
    detailKey: 'common.problem_generative_document_empty_detail',
    retryable: false,
  },
  /**
   * The client's capabilities document could not be serialized.
   *
   * 400: the caller sent something that is not a JSON object, so the prompt
   * cannot be built from it.
   */
  GENERATIVE_CAPABILITIES_INVALID: {
    status: 400,
    titleKey: 'common.problem_generative_capabilities_invalid_title',
    detailKey: 'common.problem_generative_capabilities_invalid_detail',
    retryable: false,
  },
  /**
   * The client's capabilities document exceeds
   * `GENERATIVE_CAPABILITIES_MAX_BYTES`.
   *
   * 422 rather than 413: the request is readable, it is just larger than the
   * server lets the catalog be. The client owns the vocabulary, so this ceiling
   * is the only bound the server can put on it.
   */
  GENERATIVE_CAPABILITIES_TOO_LARGE: {
    status: 422,
    titleKey: 'common.problem_generative_capabilities_too_large_title',
    detailKey: 'common.problem_generative_capabilities_too_large_detail',
    retryable: false,
  },
  /**
   * The model produced a tree that violates the envelope check — a non-v1.0
   * message, a message with no (or several) body keys, no `createSurface`, or no
   * component with id `root`.
   *
   * 502 rather than 400: the caller's request was fine, the *dependency*
   * misbehaved. The client keeps the previously rendered surface, so this is
   * recoverable by asking again.
   */
  GENERATIVE_OUTPUT_REJECTED: {
    status: 502,
    titleKey: 'common.problem_generative_output_rejected_title',
    detailKey: 'common.problem_generative_output_rejected_detail',
    retryable: true,
  },
  /**
   * `ifVersion` did not match the stored version, or a conditional write
   * targeted a layout the server does not have.
   *
   * Separate from the generic `RESOURCE_CONFLICT` so the client can tell
   * "another device wrote first — re-read then retry" apart from other
   * conflicts, and surface the stale-device hint accordingly.
   */
  LAYOUT_VERSION_CONFLICT: {
    status: 409,
    titleKey: 'common.problem_layout_version_conflict_title',
    detailKey: 'common.problem_layout_version_conflict_detail',
    retryable: false,
  },
  PLUGIN_UNKNOWN: {
    status: 400,
    titleKey: 'common.problem_plugin_unknown_title',
    detailKey: 'common.problem_plugin_unknown_detail',
    retryable: false,
  },
  PLUGIN_REVISION_CONFLICT: {
    status: 409,
    titleKey: 'common.problem_plugin_revision_conflict_title',
    detailKey: 'common.problem_plugin_revision_conflict_detail',
    retryable: false,
  },
  /**
   * The body is well-formed but carries no way to identify the dose-log slot
   * it targets (no `reminderId`, and no current medicine to fall back on).
   * Split out of the generic `VALIDATION_FAILED` 400 so a client — notably
   * the offline sync queue — can tell "the server could not match this
   * payload" apart from "this request is malformed"; the two warrant
   * different retry decisions.
   */
  DOSE_LOG_TARGET_UNRESOLVED: {
    status: 400,
    titleKey: 'common.problem_dose_log_target_unresolved_title',
    detailKey: 'common.problem_dose_log_target_unresolved_detail',
    retryable: false,
  },
  RATE_LIMITED: {
    status: 429,
    titleKey: 'common.problem_rate_limited_title',
    detailKey: 'common.problem_rate_limited_detail',
    retryable: true,
  },
  AUTH_LOGIN_RATE_LIMITED: {
    status: 429,
    titleKey: 'common.problem_auth_login_rate_limited_title',
    detailKey: 'common.problem_auth_login_rate_limited_detail',
    retryable: true,
  },
  AUTH_VERIFICATION_CODE_RATE_LIMITED: {
    status: 429,
    titleKey: 'common.problem_auth_verification_code_rate_limited_title',
    detailKey: 'common.problem_auth_verification_code_rate_limited_detail',
    retryable: true,
  },
  DEPENDENCY_UNAVAILABLE: {
    status: 503,
    titleKey: 'common.problem_dependency_unavailable_title',
    detailKey: 'common.problem_dependency_unavailable_detail',
    retryable: true,
  },
  // 与 DEPENDENCY_UNAVAILABLE 分开：前者可稍后重试，这条表示部署未配置该角色模型。
  // 同为 503 是有意的：对外仍是「暂时不可用」，稳定 code 供客户端区分映射。
  LLM_NOT_CONFIGURED: {
    status: 503,
    titleKey: 'common.problem_llm_not_configured_title',
    detailKey: 'common.problem_llm_not_configured_detail',
    retryable: false,
  },
  MODEL_PROVIDER_IN_USE: {
    status: 409,
    titleKey: 'common.problem_model_provider_in_use_title',
    detailKey: 'common.problem_model_provider_in_use_detail',
    retryable: false,
  },
  MODEL_IN_USE: {
    status: 409,
    titleKey: 'common.problem_model_in_use_title',
    detailKey: 'common.problem_model_in_use_detail',
    retryable: false,
  },
  MODEL_CONNECTION_IN_USE: {
    status: 409,
    titleKey: 'common.problem_model_connection_in_use_title',
    detailKey: 'common.problem_model_connection_in_use_detail',
    retryable: false,
  },
  MODEL_CONNECTION_DISCONNECTED: {
    status: 409,
    titleKey: 'common.problem_model_connection_disconnected_title',
    detailKey: 'common.problem_model_connection_disconnected_detail',
    retryable: false,
  },
  MODEL_CONNECTION_UNAVAILABLE: {
    status: 409,
    titleKey: 'common.problem_model_connection_unavailable_title',
    detailKey: 'common.problem_model_connection_unavailable_detail',
    retryable: false,
  },
  MODEL_AUTH_METHOD_UNSUPPORTED: {
    status: 400,
    titleKey: 'common.problem_model_auth_method_unsupported_title',
    detailKey: 'common.problem_model_auth_method_unsupported_detail',
    retryable: false,
  },
  MODEL_CREDENTIAL_REQUIRED: {
    status: 400,
    titleKey: 'common.problem_model_credential_required_title',
    detailKey: 'common.problem_model_credential_required_detail',
    retryable: false,
  },
  MODEL_CREDENTIAL_INVALID: {
    status: 400,
    titleKey: 'common.problem_model_credential_invalid_title',
    detailKey: 'common.problem_model_credential_invalid_detail',
    retryable: false,
  },
  MODEL_SELECTION_INVALID: {
    status: 400,
    titleKey: 'common.problem_model_selection_invalid_title',
    detailKey: 'common.problem_model_selection_invalid_detail',
    retryable: false,
  },
  MODEL_REASONING_UNSUPPORTED: {
    status: 400,
    titleKey: 'common.problem_model_reasoning_unsupported_title',
    detailKey: 'common.problem_model_reasoning_unsupported_detail',
    retryable: false,
  },
  MODEL_OAUTH_STATE_INVALID: {
    status: 400,
    titleKey: 'common.problem_model_oauth_state_invalid_title',
    detailKey: 'common.problem_model_oauth_state_invalid_detail',
    retryable: false,
  },
  MODEL_OAUTH_FAILED: {
    status: 401,
    titleKey: 'common.problem_model_oauth_failed_title',
    detailKey: 'common.problem_model_oauth_failed_detail',
    retryable: false,
  },
  MODEL_NOT_USABLE: {
    status: 409,
    titleKey: 'common.problem_model_not_usable_title',
    detailKey: 'common.problem_model_not_usable_detail',
    retryable: false,
  },
  MODEL_AUTH_REJECTED: {
    status: 403,
    titleKey: 'common.problem_model_auth_rejected_title',
    detailKey: 'common.problem_model_auth_rejected_detail',
    retryable: false,
  },
  MODEL_RATE_LIMITED: {
    status: 429,
    titleKey: 'common.problem_model_rate_limited_title',
    detailKey: 'common.problem_model_rate_limited_detail',
    retryable: true,
  },
  MODEL_REQUEST_REJECTED: {
    status: 400,
    titleKey: 'common.problem_model_request_rejected_title',
    detailKey: 'common.problem_model_request_rejected_detail',
    retryable: false,
  },
  MODEL_CONTEXT_EXCEEDED: {
    status: 400,
    titleKey: 'common.problem_model_context_exceeded_title',
    detailKey: 'common.problem_model_context_exceeded_detail',
    retryable: false,
  },
  MODEL_UPSTREAM_UNAVAILABLE: {
    status: 503,
    titleKey: 'common.problem_model_upstream_unavailable_title',
    detailKey: 'common.problem_model_upstream_unavailable_detail',
    retryable: true,
  },
  MODEL_UPSTREAM_TIMEOUT: {
    status: 504,
    titleKey: 'common.problem_model_upstream_timeout_title',
    detailKey: 'common.problem_model_upstream_timeout_detail',
    retryable: true,
  },
  MODEL_INPUT_UNSUPPORTED: {
    status: 400,
    titleKey: 'common.problem_model_input_unsupported_title',
    detailKey: 'common.problem_model_input_unsupported_detail',
    retryable: false,
  },
  MODEL_ENDPOINT_BLOCKED: {
    status: 400,
    titleKey: 'common.problem_model_endpoint_blocked_title',
    detailKey: 'common.problem_model_endpoint_blocked_detail',
    retryable: false,
  },
  DEPENDENCY_BAD_GATEWAY: {
    status: 502,
    titleKey: 'common.problem_dependency_bad_gateway_title',
    detailKey: 'common.problem_dependency_bad_gateway_detail',
    retryable: true,
  },
  DEPENDENCY_TIMEOUT: {
    status: 504,
    titleKey: 'common.problem_dependency_timeout_title',
    detailKey: 'common.problem_dependency_timeout_detail',
    retryable: true,
  },
  INTERNAL_ERROR: {
    status: 500,
    titleKey: 'common.problem_internal_error_title',
    detailKey: 'common.problem_internal_error_detail',
    retryable: false,
  },
  SERVER_SHUTDOWN: {
    status: 503,
    titleKey: 'common.problem_server_shutdown_title',
    detailKey: 'common.problem_server_shutdown_detail',
    retryable: true,
  },
  STREAM_CANCELLED: {
    status: 499,
    titleKey: 'common.problem_stream_cancelled_title',
    detailKey: 'common.problem_stream_cancelled_detail',
    retryable: false,
  },
} as const;

export type ProblemCode = keyof typeof definitions;

export interface ProblemCatalogOptions {
  lang: string;
  args?: Record<string, string | number>;
  title?: string;
  detail?: string;
  retryable?: boolean;
  errors?: Record<string, unknown>;
  retryAfter?: number;
  traceId?: string;
}

@Injectable()
export class ProblemCatalog {
  constructor(private readonly i18n: I18nService) {}

  isKnown(code: string): code is ProblemCode {
    return Object.hasOwn(definitions, code);
  }

  matchesStatus(code: string, status: number): code is ProblemCode {
    return this.isKnown(code) && definitions[code].status === status;
  }

  /**
   * HTTP status for a registered code.
   *
   * `throw new Error` is deliberate: this is a **programmer invariant** (every
   * code reaching here is registered by construction), not a domain failure —
   * wrapping it in `DomainFailureException` would make an internal coding bug
   * look like something the client could act on.
   */
  statusFor(code: string): number {
    if (!this.isKnown(code)) {
      throw new Error(`Unknown Problem Details code: ${code}`);
    }
    return definitions[code].status;
  }

  build(code: string, options: ProblemCatalogOptions): ProblemDetails {
    if (!this.isKnown(code)) {
      // Same invariant as `statusFor`: an unregistered code must never reach
      // the wire, so this fails loudly rather than falling back silently.
      throw new Error(`Unknown Problem Details code: ${code}`);
    }
    const definition = definitions[code];

    const translate = (key: string): string => {
      const translateOptions =
        options.args == null
          ? { lang: options.lang }
          : { lang: options.lang, args: options.args };
      return this.i18n.t(key, translateOptions);
    };
    const retryable = options.retryable ?? definition.retryable;

    return buildProblemDetails({
      status: definition.status,
      code,
      title: options.title ?? translate(definition.titleKey),
      detail: options.detail ?? translate(definition.detailKey),
      retryable,
      ...(options.errors == null ? {} : { errors: options.errors }),
      ...(options.retryAfter == null ? {} : { retryAfter: options.retryAfter }),
      ...(options.traceId == null ? {} : { traceId: options.traceId }),
    });
  }
}
