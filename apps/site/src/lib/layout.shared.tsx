import type { DocsLayoutProps } from 'fumadocs-ui/layouts/notebook'

import { site, withBase } from '@/lib/sites'

/**
 * Layout options for the documentation, targeting `fumadocs-ui/layouts/notebook`.
 *
 * ## Why notebook and not `layouts/docs`
 *
 * The default docs layout ships a **mobile-only** navbar: on a desktop there is
 * nothing above the content, so every entry has to live in the sidebar. Notebook
 * adds a real navbar, which is the difference this switches on.
 *
 * ## Why `nav.mode: 'auto'` and not `'top'`
 *
 * With `'top'`, notebook moves the sidebar's collapse button to the far right of
 * the navbar — past the GitHub link and the theme switch. That puts a control for
 * the **left** panel at the opposite end of the screen from the thing it
 * controls. In `'auto'` the title and the collapse button live in the sidebar
 * header instead, directly above the tree.
 */
export function notebookOptions(): Omit<DocsLayoutProps, 'tree' | 'children'> {
  return {
    nav: {
      title: site.product,
      // Leaves the docs area and returns to the landing page.
      url: '/',
      mode: 'auto',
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
          <a
            href={withBase('/api-reference/')}
            className="relative flex flex-row items-center gap-2 rounded-lg p-2 text-start text-fd-muted-foreground wrap-anywhere transition-colors hover:bg-fd-accent/50 hover:text-fd-accent-foreground/80"
          >
            API
          </a>
        ),
      },
      {
        type: 'custom',
        on: 'menu',
        children: (
          <a
            href={withBase('/compodoc/')}
            className="relative flex flex-row items-center gap-2 rounded-lg p-2 text-start text-fd-muted-foreground wrap-anywhere transition-colors hover:bg-fd-accent/50 hover:text-fd-accent-foreground/80"
          >
            Architecture
          </a>
        ),
      },
    ],
  }
}