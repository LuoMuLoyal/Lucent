import { Injectable } from '@nestjs/common';

import {
  WorkerRuntime,
  type WorkerTurnInput,
  type WorkerTurnReport,
} from '../ports/worker-runtime.js';

/**
 * Zero-LLM Worker: acknowledges triggers and ends the Assignment as ready.
 * Swap for an assistant graph/deepagents adapter without changing dispatch.
 */
@Injectable()
export class StubWorkerRuntime extends WorkerRuntime {
  run(input: WorkerTurnInput): Promise<WorkerTurnReport> {
    return Promise.resolve({
      kind: 'ready',
      end: true,
      body: {
        stub: true,
        workerSessionId: input.workerSessionId,
        triggerIds: input.triggers.map((t) => t.id),
      },
    });
  }
}
