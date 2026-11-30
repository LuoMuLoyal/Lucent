/**
 * Sync entry point.
 *
 * Run as `pnpm --filter @lucent/site sync:docs`. Node 26 strips the types
 * natively, so there is no build step and no tsx dependency.
 */
import { createContext, moduleDir } from './context.ts'
import { printReport } from './report.ts'
import { sync } from './run.ts'

printReport(await sync(createContext(moduleDir(import.meta.url))))
