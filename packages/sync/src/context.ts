/**
 * Path resolution — the single place that knows where anything lives.
 *
 * ## Why the roots are not derived from "the directory above"
 *
 * The old layout had three sibling checkouts and resolved Lucent as
 * `<parent>/Lucent`. That worked only by coincidence of the directory being
 * named `Lucent`, and it failed silently everywhere else: the sync reported
 * success while copying from an empty tree.
 *
 * There are exactly two roots now, and each is identified positively:
 *   - `repoRoot` is found by walking up to the marker `pnpm-workspace.yaml`;
 *   - `luminousRoot` is a separate checkout that must sit at `../Luminous`
 *     **and** contain `pubspec.yaml`. Missing markers raise an error instead
 *     of producing an empty sync.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Marker for this monorepo's root. */
const WORKSPACE_MARKER = 'pnpm-workspace.yaml'

/** Marker that positively identifies the Luminous Flutter checkout. */
const LUMINOUS_MARKER = 'pubspec.yaml'

/** A path-only view of the world. Modules take this; none of them self-derive. */
export interface SyncContext {
  /** Lucent monorepo root — also the source of Lucent's own documentation. */
  repoRoot: string
  /** Parent directory that holds the sibling checkouts. */
  workspaceRoot: string
  /** The Luminous Flutter checkout. */
  luminousRoot: string
  /** Target app root (`apps/site`). */
  appRoot: string
  /** Where synced Markdown lands: `<appRoot>/content/docs`. */
  contentDir: string
}

/** Walk up from `start` to the first directory containing `marker`. */
export function findUp(start: string, marker: string): string {
  let dir = resolve(start)
  for (;;) {
    if (existsSync(join(dir, marker))) return dir
    const parent = dirname(dir)
    if (parent === dir) {
      throw new Error(
        `Could not find ${marker} above ${start}.\n` +
          '  That marker defines the monorepo root; if the layout changed, update findUp in packages/sync/src/context.ts.',
      )
    }
    dir = parent
  }
}

/**
 * Resolve every path the sync needs.
 *
 * @param fromDir directory of a module inside this package (used to find the repo root)
 */
export function createContext(fromDir: string): SyncContext {
  const repoRoot = findUp(fromDir, WORKSPACE_MARKER)
  const workspaceRoot = dirname(repoRoot)
  const appRoot = join(repoRoot, 'apps', 'site')
  const luminousRoot = join(workspaceRoot, 'Luminous')

  if (!existsSync(join(appRoot, 'vite.config.ts'))) {
    throw new Error(
      `No site app at ${appRoot}: expected a vite.config.ts there.\n` +
        '  The sync target is the TanStack Start app; a Next.js project would have next.config.mjs instead.',
    )
  }

  // Checked eagerly: a missing Luminous checkout must fail here, not produce a
  // half-empty sync whose counts still look plausible.
  if (!existsSync(join(luminousRoot, LUMINOUS_MARKER))) {
    throw new Error(
      `No Luminous checkout at ${luminousRoot} (missing ${LUMINOUS_MARKER}).\n` +
        '  Luminous is a separate repository that must be checked out beside Lucent:\n' +
        '    <workspace>/{Lucent,Luminous}\n' +
        '  Without it the sync would succeed while copying nothing.',
    )
  }

  return {
    repoRoot,
    workspaceRoot,
    luminousRoot,
    appRoot,
    contentDir: join(appRoot, 'content', 'docs'),
  }
}

/** Directory of the calling module, for `createContext`. */
export function moduleDir(importMetaUrl: string): string {
  return dirname(fileURLToPath(importMetaUrl))
}
