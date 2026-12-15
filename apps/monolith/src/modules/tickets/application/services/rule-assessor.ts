import { Injectable } from '@nestjs/common';

import {
  assessWithRules,
  type AssessorInput,
  type AssessorOutcome,
} from '../../domain/policies/assess.js';
import { DispatchAssessor } from '../ports/assessor.js';

/** Wraps domain `assessWithRules` — still zero LLM. */
@Injectable()
export class RuleDispatchAssessor extends DispatchAssessor {
  assess(input: AssessorInput): Promise<AssessorOutcome> {
    return Promise.resolve(assessWithRules(input));
  }
}
