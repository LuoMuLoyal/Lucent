import { Injectable } from '@nestjs/common';

import {
  DEFAULT_GATE_POLICY,
  type GatePolicy,
} from '../../domain/policies/gate.js';
import { DispatchPolicyReader } from '../ports/policy-reader.js';

/**
 * Static fallback: proactive off for every user.
 * Production binds {@link SettingsDispatchPolicyReader} instead.
 */
@Injectable()
export class DefaultDispatchPolicyReader extends DispatchPolicyReader {
  forUser(_userId: string): Promise<GatePolicy> {
    return Promise.resolve(DEFAULT_GATE_POLICY);
  }
}
