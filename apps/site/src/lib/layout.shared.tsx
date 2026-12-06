import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

import { site, withBase } from '@/lib/sites'

/**
 * Options shared by every Fumadocs layout (docs / home).
 *
 * `nav.url` is `/`, which leaves the docs area and returns to the landing page.
 *
 * ## Why two of these entries are raw anchors
 *
 * `/api-reference/` and `/compodoc/` are not routes of this app: they are
 * separate static sites built next to it (`scripts/build-api-docs.ts` and
 * `pnpm docs:compodoc`). Passing them as normal `main` links would route them
 * through TanStack's `<Link>`, which only knows this app's route tree — the
 * click would land on a missing route instead of the reference.
 *
 * A custom item keeps the sidebar placement and styling while emitting a plain
 * `<a>`, so the browser performs a real navigation and the standalone site boots
 * from its own HTML. The classes are the ones Fumadocs applies to a sidebar
 * entry, repeated here because a custom item bypasses that renderer.
 */
const sidebarLinkClass =
  'relative flex flex-row items-center gap-2 rounded-lg p-2 text-start text-fd-muted-foreground wrap-anywhere transition-colors hover:bg-fd-accent/50 hover:text-fd-accent-foreground/80'

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: site.product,
      url: '/',
    },
    githubUrl: site.github,
    links: [
      {
        type: 'main',
        on: 'menu',
        text: 'Graph',
        url: '/graph',
      },
      {
        type: 'custom',
        on: 'menu',
        children: (
          <a href={withBase('/api-reference/')} className={sidebarLinkClass}>
            API
          </a>
        ),
      },
      {
        type: 'custom',
        on: 'menu',
        children: (
          <a href={withBase('/compodoc/')} className={sidebarLinkClass}>
            Architecture
          </a>
        ),
      },
    ],
  }
}