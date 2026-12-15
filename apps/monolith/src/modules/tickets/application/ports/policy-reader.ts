import type { GatePolicy } from '../../domain/policies/gate.js';

/** Outbound port: resolve per-user gate knobs (settings later). */
export abstract class DispatchPolicyReader {
  abstract forUser(userId: string): Promise<GatePolicy>;
}
