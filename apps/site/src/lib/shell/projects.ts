/**
 * What the left rail shows: projects, the pages under each, and the terminal
 * transcript that goes with them.
 *
 * ## Why this is data and not markup
 *
 * The rail used to be one hard-coded project with a four-item page list, so
 * "the site is an IDE" was a shape rather than a structure — there was nothing
 * to switch between. With two projects, the rail has to render a list of them,
 * which means the shape belongs in a value.
 *
 * ## Why pages are routes rather than client state
 *
 * Switching projects *is* navigation here. Every page is prerendered to its own
 * HTML and has its own URL; a client-only switcher would make one of the two
 * projects unlinkable and unindexable, which is the one thing this site cannot
 * afford. The rail groups the routes by project, and moving between groups is an
 * ordinary link.
 */

export type ProjectId = 'luminous' | 'personal'

export interface RailPage {
  /** Matches the route family that renders it. */
  id: string
  href: string
  /** Sprite symbol id, e.g. `#i-file`. */
  icon: string
  /** Translation key under `home.*`. */
  labelKey: string
}

export interface RailProject {
  id: ProjectId
  /** Shown in the rail and in the title bar's `project › workspace` breadcrumb. */
  labelKey: string
  /** The workspace name under the project, e.g. `site`. */
  workspace: string
  pages: RailPage[]
}

/**
 * The prompts the terminal replays, per project.
 *
 * Kept beside the rail rather than in `client/main.ts`: the transcript is the
 * project's, not the page's, and the client script only animates whatever is in
 * the markup. A project without an entry falls back to the site's.
 */
export interface TerminalScript {
  command: string
  output: string[]
}

export const PROJECTS: RailProject[] = [
  {
    id: 'luminous',
    labelKey: 'home.projectLuminous',
    workspace: 'site',
    pages: [
      { id: 'landing', href: '/', icon: '#i-file', labelKey: 'home.landing' },
      { id: 'blog', href: '/blog/', icon: '#i-file-text', labelKey: 'home.blog' },
      { id: 'docs', href: '/docs/', icon: '#i-book', labelKey: 'home.docs' },
      { id: 'extensions', href: '/extensions/', icon: '#i-blocks', labelKey: 'home.extensions' },
    ],
  },
  {
    id: 'personal',
    labelKey: 'home.projectPersonal',
    workspace: 'whoami',
    pages: [
      { id: 'about', href: '/personal/', icon: '#i-circle-help', labelKey: 'home.about' },
      { id: 'album', href: '/personal/album/', icon: '#i-file', labelKey: 'home.album' },
    ],
  },
]

export const TERMINALS: Record<ProjectId, TerminalScript> = {
  luminous: {
    command: 'luminous ask "what should I look at?"',
    output: [
      '≡ reading personal records',
      '◎ knowledge graph · lookup',
      '✚ drug detail · lookup',
      '↯ skill or mcp · called',
      '✓ reply · one suggestion, waiting for you',
    ],
  },
  personal: {
    command: 'whoami --verbose',
    output: [
      'LuoMuLoyal · independent developer',
      '≡ shipping Luminous since 2026-03',
      '◎ backend, client, and the site you are reading',
      '↗ github.com/LuoMuLoyal',
    ],
  },
}

/** The project a page belongs to, from the page id the route passes as `nav`. */
export function projectForPage(pageId: string): RailProject {
  for (const project of PROJECTS) {
    if (project.pages.some((page) => page.id === pageId)) return project
  }
  return PROJECTS[0]!
}