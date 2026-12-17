/**
 * WebSocket close codes for the runner gateway.
 * Numeric values aligned with Orca relay-contract close-codes (MIT) so clients
 * can reuse the same "auth failed / offline / limit" intuition; Lucent owns
 * the frame schema (`lucent.runner.v1`).
 *
 * Source: `tmp/orca-main/cloud/packages/relay-contract/src/close-codes.ts`
 */
export const RUNNER_CLOSE_CODE = {
  BAD_CREDENTIAL: 4401,
  NOT_FOUND: 4404,
  PROTOCOL_ERROR: 4400,
  LIMIT_EXCEEDED: 4429,
  DRAINING: 4503,
} as const;

export type RunnerCloseCode =
  (typeof RUNNER_CLOSE_CODE)[keyof typeof RUNNER_CLOSE_CODE];
