/**
 * Process-role vocabulary for the api/worker split (`WORKER_MODE`).
 *
 * `WORKER_MODE` is a **bootstrap key**: the role is decided before Nest exists
 * and never changes while the process runs. That is why it is not a runtime
 * snapshot key (a role cannot be hot-switched — the Worker was already wired or
 * not) and why `main.ts` reads it from `process.env` directly.
 *
 * Everything *inside* the DI graph reads the role from
 * `BullmqQueueFactory.mode` instead, which resolves the same key through
 * `ConfigService`. One read path per caller, one source at runtime:
 * `@nestjs/config` writes its validated result back into `process.env`, so the
 * two agree by construction rather than by convention.
 */

import { EnvKey } from '../../config/env/env-keys.enum.js';

/**
 * Process role in a split deployment.
 *
 * The split is about **whether this process consumes**, not whether it holds a
 * queue handle: both `api` and `worker` create the `Queue`, because a processor
 * may enqueue from inside the consuming process (suggestion recompute's
 * `event-trigger` path does exactly that). Only the `Worker` is gated.
 */
export type QueueFactoryMode = 'full' | 'api' | 'worker';

/**
 * Normalises a raw `WORKER_MODE` value into a mode.
 *
 * The env schema rejects anything but the three known values at startup, so
 * this only has to resolve the two ambiguous spellings a template can produce:
 * unset and the empty string both mean "not configured" (= `full`), never an
 * unknown fourth mode.
 */
export function resolveWorkerMode(raw: string | undefined): QueueFactoryMode {
  const value = raw?.trim().toLowerCase();
  if (value === 'api' || value === 'worker') {
    return value;
  }
  return 'full';
}

/**
 * The role this process is running as, read before the DI graph exists.
 *
 * Only bootstrap code (`main.ts`) should call this. Anything constructed by
 * Nest must read `BullmqQueueFactory.mode`, so that a spec can drive the role
 * through its `ConfigService` double instead of mutating the real environment.
 */
export function currentWorkerMode(): QueueFactoryMode {
  return resolveWorkerMode(process.env[EnvKey.WORKER_MODE]);
}

/**
 * True in the `api` role: this process serves HTTP and enqueues, and must
 * **never** execute heavy work itself.
 *
 * For standalone call sites — free functions that have no injected factory
 * (e.g. `enqueueOrFallback`). Anything constructed by Nest should read
 * `BullmqQueueFactory.mode` instead, so a spec can drive the role without
 * touching the real environment.
 */
export function isApiProcess(): boolean {
  return currentWorkerMode() === 'api';
}
