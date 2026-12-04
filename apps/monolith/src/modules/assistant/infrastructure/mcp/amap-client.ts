/**
 * Amap is no longer a process-wide port.
 *
 * The per-call MCP client lives in `modules/connectors/infrastructure/mcp/session.ts`
 * (a fresh SDK client each call, for the same reason this file used to give:
 * the client owns a session id and a streaming body). When `AMAP_MCP_ENABLED`
 * and `AMAP_MCP_KEY` are set, that key is still offered as a builtin server
 * with slug `amap` until the user installs their own `amap` connector, which
 * replaces it. Installing from the catalog copies the ops key into that
 * user's encrypted credential once.
 */
export const AMAP_BUILTIN_CONNECTOR_ID = 'builtin:amap';
