import type { GatePolicy } from '../../domain/policies/gate.js';

/** Outbound port: resolve per-user gate knobs from notification preferences. */
export abstract class DispatchPolicyReader {
  abstract forUser(userId: string): Promise<GatePolicy>;
}
