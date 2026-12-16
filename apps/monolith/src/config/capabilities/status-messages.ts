/**
 * Operator / end-user messaging for resolved capability declarations.
 * Status is derived from declared value + whether `requires` are met.
 */
import type { CapabilityKind } from './catalog.js';

export const CAPABILITY_RUNTIME_STATUSES = [
  'active',
  'inactive',
  'degraded',
  'blocked',
] as const;

export type CapabilityRuntimeStatus =
  (typeof CAPABILITY_RUNTIME_STATUSES)[number];

export type CapabilityStatusMessages = {
  status: CapabilityRuntimeStatus;
  operatorMessage: string;
  userMessage: string | null;
  enableHint: string | null;
};

type MessageInput = {
  id: string;
  kind: CapabilityKind;
  envKey: string;
  label: string;
  declared: boolean | string;
  requirementsMet: boolean;
  note?: string;
};

function inactiveToggle(
  envKey: string,
  label: string,
): CapabilityStatusMessages {
  return {
    status: 'inactive',
    operatorMessage: `${label} is off (${envKey}=false). Related tools and ops soft-degrade; Nest modules may still load.`,
    userMessage: `${label} is not enabled on this deployment.`,
    enableHint: `Set ${envKey}=true and provide required secrets / sidecar URL, then restart (or publish runtime overlay where allowed).`,
  };
}

function blockedRequires(
  label: string,
  envKey: string,
  declared: boolean | string,
): CapabilityStatusMessages {
  const declaredText =
    typeof declared === 'boolean' ? String(declared) : declared || '(empty)';
  return {
    status: 'blocked',
    operatorMessage: `${label} is declared (${envKey}=${declaredText}) but required capabilities are off — compose profile omitted until dependencies are enabled.`,
    userMessage: `${label} cannot run until its dependencies are enabled on this deployment.`,
    enableHint: `Enable the required catalog slots listed on this capability, keep ${envKey}=${declaredText}, then restart.`,
  };
}

function activeToggle(label: string, envKey: string): CapabilityStatusMessages {
  return {
    status: 'active',
    operatorMessage: `${label} is enabled (${envKey}=true).`,
    userMessage: null,
    enableHint: null,
  };
}

function choiceInactive(
  label: string,
  envKey: string,
  declared: string,
  userMessage: string | null,
  enableHint: string,
): CapabilityStatusMessages {
  return {
    status: 'inactive',
    operatorMessage: `${label} is inactive (${envKey}=${declared || '(empty)'}).`,
    userMessage,
    enableHint,
  };
}

function choiceActive(
  label: string,
  envKey: string,
  declared: string,
): CapabilityStatusMessages {
  return {
    status: 'active',
    operatorMessage: `${label} is active (${envKey}=${declared}).`,
    userMessage: null,
    enableHint: null,
  };
}

function choiceDegraded(
  _label: string,
  _envKey: string,
  _declared: string,
  operatorMessage: string,
  userMessage: string | null,
  enableHint: string | null,
): CapabilityStatusMessages {
  return {
    status: 'degraded',
    operatorMessage,
    userMessage,
    enableHint,
  };
}

/**
 * Build status + human-facing messages for one resolved catalog slot.
 */
export function buildCapabilityStatusMessages(
  input: MessageInput,
): CapabilityStatusMessages {
  const { id, kind, envKey, label, declared, requirementsMet } = input;

  if (kind === 'toggle') {
    if (declared !== true) {
      return inactiveToggle(envKey, label);
    }
    if (!requirementsMet) {
      return blockedRequires(label, envKey, declared);
    }
    return activeToggle(label, envKey);
  }

  // choice
  const value = typeof declared === 'string' ? declared : String(declared);

  if (!requirementsMet && isChoiceIntendingOn(id, value)) {
    return blockedRequires(label, envKey, value);
  }

  switch (id) {
    case 'storage':
      return choiceActive(label, envKey, value);

    case 'mail':
      if (value === 'log') {
        return choiceDegraded(
          label,
          envKey,
          value,
          'Mail driver is log-only: messages are written to process logs and never leave the host. Email verification and password reset will not reach inboxes.',
          'This deployment does not send real email (mail is log-only).',
          'Set MAIL_DRIVER=smtp and configure SMTP_* secrets to deliver mail.',
        );
      }
      return choiceActive(label, envKey, value);

    case 'ai':
      if (value.length === 0) {
        return choiceInactive(
          label,
          envKey,
          value,
          'Operator AI models are not configured on this deployment.',
          'Set AI_PROVIDER to openai-compatible or a MODEL_PROTOCOLS value, plus per-role AI_*_BASE_URL / API_KEY / MODEL.',
        );
      }
      return choiceActive(label, envKey, value);

    case 'push':
      if (value === 'none') {
        return choiceInactive(
          label,
          envKey,
          value,
          'Push notifications are disabled on this deployment.',
          'Set PUSH_PROVIDER=jpush (with JPUSH_* credentials) or PUSH_PROVIDER=log for a local sink.',
        );
      }
      if (value === 'log') {
        return choiceDegraded(
          label,
          envKey,
          value,
          'Push provider is log-only: delivery intent is logged, no vendor push is sent.',
          'Push notifications are not delivered to devices (log sink only).',
          'Set PUSH_PROVIDER=jpush and JPUSH_APP_KEY / JPUSH_MASTER_SECRET for real delivery.',
        );
      }
      return choiceActive(label, envKey, value);

    case 'reverse_proxy':
      if (value === 'none') {
        return choiceInactive(
          label,
          envKey,
          value,
          null,
          'Set REVERSE_PROXY=caddy|traefik|nginx, PROXY_DOMAIN, TRUST_PROXY=true, and matching COMPOSE_PROFILES.',
        );
      }
      return choiceActive(label, envKey, value);

    case 'vector':
      if (value === 'none') {
        return choiceInactive(
          label,
          envKey,
          value,
          'Semantic medicine passage search is disabled on this deployment.',
          'Set VECTOR_PROVIDER=pgvector (needs CREATE EXTENSION vector) or milvus|qdrant|chroma with the matching URL env.',
        );
      }
      if (value === 'pgvector') {
        return choiceActive(label, envKey, value);
      }
      return choiceActive(label, envKey, value);

    case 'otel_exporter':
      if (value === 'external') {
        return choiceActive(label, envKey, value);
      }
      return choiceActive(label, envKey, value);

    case 'observability_sink':
      return choiceActive(label, envKey, value);

    case 'worker_mode':
      return choiceActive(label, envKey, value);

    default:
      if (value.length === 0 || value === 'none') {
        return choiceInactive(
          label,
          envKey,
          value,
          `${label} is not enabled on this deployment.`,
          `Set ${envKey} to an active choice and restart.`,
        );
      }
      return choiceActive(label, envKey, value);
  }
}

/** Whether a choice value means the operator intends the capability on. */
function isChoiceIntendingOn(id: string, value: string): boolean {
  if (value.length === 0 || value === 'none') {
    return false;
  }
  if (id === 'mail' && value === 'log') {
    // log is intentional degraded, not "off"
    return true;
  }
  if (id === 'push' && value === 'log') {
    return true;
  }
  return true;
}

/** Stable codes for assistant deployment notices (client may l10n by code). */
export const DEPLOYMENT_NOTICE_CODES = [
  'retrieval_disabled',
  'ontology_disabled',
  'hypergraph_disabled',
  'memory_disabled',
  'operator_ai_unconfigured',
  'mail_log_only',
  'push_disabled',
  'vector_disabled',
  'vector_extension_missing',
] as const;

export type DeploymentNoticeCode = (typeof DEPLOYMENT_NOTICE_CODES)[number];

export type DeploymentNotice = {
  code: DeploymentNoticeCode;
  message: string;
};

/** English prose for tool disabledReason values. */
export function toolDisabledMessage(reason: string | null): string | null {
  if (reason == null) {
    return null;
  }
  switch (reason) {
    case 'chat_disabled':
      return 'Assistant chat is turned off in your settings.';
    case 'context_disabled':
      return 'Required health context permissions are not granted.';
    case 'model_not_configured':
      return 'No usable chat model is configured for this account.';
    case 'model_auth_required':
      return 'The selected model needs re-authorization or valid credentials.';
    case 'model_tool_unsupported':
      return 'The current model does not support tool use.';
    case 'not_implemented':
      return 'This tool is not implemented on the server yet.';
    case 'retrieval_unavailable':
      return 'Medicine knowledge search (LightRAG) is not enabled on this deployment.';
    case 'ontology_unavailable':
      return 'Ontology reasoning (Semantica) is not enabled on this deployment.';
    case 'hypergraph_unavailable':
      return 'Knowledge hypergraph queries are not enabled on this deployment.';
    case 'connector_unavailable':
      return 'An external connector required by this tool is unavailable.';
    case 'connector_auth_expired':
      return 'An external connector needs re-authorization.';
    default:
      return `This tool is unavailable (${reason}).`;
  }
}
