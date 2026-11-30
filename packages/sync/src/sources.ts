/**
 * Source discovery.
 *
 * ## Why nothing is enumerated here
 *
 * A hand-maintained table of "directory X goes to path Y" is a second copy of
 * the documentation layout. It drifts: a directory is added to a source
 * repository and the site silently keeps missing it until someone remembers to
 * add a rule. There is no compile error and no failing check — the pages are
 * just absent.
 *
 * Instead each documentation root is scanned. The layout comes from the tree:
 *
 *   <root>/docs/**                      → content/docs/<repo>/**
 *   <root>/plans/*.md                   → content/docs/<repo>/plans/*.md
 *   <root>/<readmeDir>/<name>/README.md → content/docs/<repo>/<basename(readmeDir)>/<name>.md
 *
 * A source without one of these directories simply contributes nothing, and
 * the gate reports that rather than a rule that was forgotten.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { SyncContext } from './context.ts'

/** One documentation source and the name its pages are published under. */
export interface SourceSpec {
  /** Key used in the report and as the first path segment. */
  name: string
  /** Repository root. */
  root: string
  /**
   * Directories whose **subdirectories** each contribute one `README.md`.
   * These are code-adjacent documentation, not files under `docs/`.
   */
  readmeDirs: string[]
}

/** The sources to scan. */
export function buildSources(ctx: SyncContext): SourceSpec[] {
  return [
    {
      name: 'lucent',
      root: ctx.repoRoot,
      readmeDirs: [join('apps', 'monolith', 'src', 'modules')],
    },
    {
      name: 'luminous',
      root: ctx.luminousRoot,
      readmeDirs: [join('lib', 'features')],
    },
  ]
}

/** A directory to copy into a destination prefix. */
export interface CopyJob {
  label: string
  from: string
  to: string
}

/** A README directory: one page per subdirectory. */
export interface ReadmeJob {
  from: string
  to: string
}

/** Expand one source into the directories it actually has. */
export function discover(source: SourceSpec): { jobs: CopyJob[]; readmeDirs: ReadmeJob[] } {
  const jobs: CopyJob[] = []

  const docs = join(source.root, 'docs')
  if (existsSync(docs)) {
    jobs.push({ label: `${source.name}/docs`, from: docs, to: source.name })
  }

  const plans = join(source.root, 'plans')
  if (existsSync(plans)) {
    jobs.push({ label: `${source.name}/plans`, from: plans, to: `${source.name}/plans` })
  }

  const readmeDirs = source.readmeDirs
    .map((rel) => ({
      from: join(source.root, rel),
      // Publish under the directory's own name (`modules`, `features`), which
      // is what a reader expects and what the directory is called.
      to: `${source.name}/${rel.split(/[\\/]/).filter(Boolean).pop() ?? 'readme'}`,
    }))
    .filter((entry) => existsSync(entry.from))

  return { jobs, readmeDirs }
}
