/**
 * Budgets for user-installed MCP connectors.
 *
 * The encryption key is a secret and is deliberately absent: it stays in
 * `.env` and is checked at startup, same as `AMAP_MCP_KEY`.
 */

import { EnvKey } from '../../env/env-keys.enum.js';
import { numberField, type RuntimeFieldSpec } from './field-spec.js';

export const CONNECTOR_DEFAULT_TIMEOUT_MS = 10_000;
export const CONNECTOR_MAX_TOOLS_PER_SERVER = 50;
export const CONNECTOR_MAX_SERVERS_PER_USER = 20;
/** Matches `EXTERNAL_CATALOG_SUMMARY_MAX_LENGTH` in the assistant domain. */
export const CONNECTOR_CATALOG_SUMMARY_MAX_LENGTH = 160;

const TIMEOUT_MIN_MS = 1_000;
const TIMEOUT_MAX_MS = 120_000;
const TOOLS_MIN = 1;
const TOOLS_MAX = 200;
const SERVERS_MIN = 1;
const SERVERS_MAX = 100;
const SUMMARY_MIN = 40;
const SUMMARY_MAX = 500;

export const connectorRuntimeFields = {
  [EnvKey.CONNECTOR_DEFAULT_TIMEOUT_MS]: numberField({
    family: 'connectors',
    min: TIMEOUT_MIN_MS,
    max: TIMEOUT_MAX_MS,
    defaultValue: CONNECTOR_DEFAULT_TIMEOUT_MS,
  }),
  [EnvKey.CONNECTOR_MAX_TOOLS_PER_SERVER]: numberField({
    family: 'connectors',
    min: TOOLS_MIN,
    max: TOOLS_MAX,
    defaultValue: CONNECTOR_MAX_TOOLS_PER_SERVER,
  }),
  [EnvKey.CONNECTOR_MAX_SERVERS_PER_USER]: numberField({
    family: 'connectors',
    min: SERVERS_MIN,
    max: SERVERS_MAX,
    defaultValue: CONNECTOR_MAX_SERVERS_PER_USER,
  }),
  [EnvKey.CONNECTOR_CATALOG_SUMMARY_MAX_LENGTH]: numberField({
    family: 'connectors',
    min: SUMMARY_MIN,
    max: SUMMARY_MAX,
    defaultValue: CONNECTOR_CATALOG_SUMMARY_MAX_LENGTH,
  }),
} satisfies Record<string, RuntimeFieldSpec<unknown>>;
