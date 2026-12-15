import type {
  AssessorInput,
  AssessorOutcome,
} from '../../domain/policies/assess.js';

/** Outbound port: decide accept/ignore/stop for an admitted Eval batch. */
export abstract class DispatchAssessor {
  abstract assess(input: AssessorInput): Promise<AssessorOutcome>;
}
