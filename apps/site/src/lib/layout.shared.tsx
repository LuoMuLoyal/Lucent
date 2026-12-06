import type { DocsLayoutProps } from 'fumadocs-ui/layouts/notebook'
import { useTranslation } from 'react-i18next'

import { site, withBase } from '@/lib/sites'
import { siteI18n } from '@/site-i18n/instance'
import { SiteLocaleSwitch } from '@/site-i18n/switch'

/**
 * Layout options for the documentation, targeting `fumadocs-ui/layouts/notebook`.
 *
 * ## Why notebook and not `layouts/docs`
 *
 * The default docs layout ships a **mobile-only** navbar: on a desktop there is
 * nothing above the content, so every entry has to live in the sidebar. That is
 * why the graph, the API reference and the architecture reference used to sit
 * beside `Introduction` and `Error codes` as if they were chapters — they had
 * nowhere else to go.
 *
 * Notebook adds a real navbar, and `links` with `on: 'nav'` land in it, which
 * separates *cross-section destinations* from *the tree being read*. Cloudflare,
 * Mintlify and Stripe all draw that line the same way: reference material is a
 * top-level destination, not a chapter.
 *
 * ## Why `nav.mode: 'auto'` and not `'top'`
 *
 * With `'top'`, notebook moves the sidebar's collapse button to the far right of
 * the navbar — past the GitHub link and the theme switch. That puts a control for
 * the **left** panel at the opposite end of the screen from the thing it
 * controls. In `'auto'` the title and the collapse button live in the sidebar
 * header instead, directly above the tree, and the navbar keeps the section
 * links. Same navbar, control next to its subject.
 */
export function useNotebookOptions(): Omit<DocsLayoutProps, 'tree' | 'children'> {
  const { t } = useTranslation('site', { i18n: siteI18n })

  return {
    nav: {
      ...baseNav(),
      mode: 'auto',
    },
    githubUrl: site.github,
    links: [
      {
        type: 'main',
        on: 'nav',
        text: t('nav.graph'),
        url: '/graph',
      },
      externalNavLink('/api-reference/', t('nav.api')),
      externalNavLink('/compodoc/', t('nav.architecture')),
      {
        type: 'custom',
        on: 'nav',
        children: <SiteLocaleSwitch />,
      },
    ],
  }
}

function baseNav() {
  return {
    title: site.product,
    // Leaves the docs area and returns to the landing page.
    url: '/',
  }
}

/**
 * A navbar entry for a static sibling app.
 *
 * A `custom` item renders its children as-is, which is the only way to get a
 * plain `<a>`: `main` items go through the router, and `/api-reference/` is not
 * in this app's route tree. The classes are the ones notebook applies to a
 * navbar link, restated because a custom item bypasses that renderer.
 */
function externalNavLink(href: string, label: string) {
  return {
    type: 'custom' as const,
    on: 'nav' as const,
    children: (
      <a
        href={withBase(href)}
        className="text-sm text-fd-muted-foreground transition-colors hover:text-fd-accent-foreground"
      >
        {label}
      </a>
    ),
  }
}