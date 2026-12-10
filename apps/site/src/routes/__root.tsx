import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { RootProvider } from 'fumadocs-ui/provider/tanstack'
import { useTranslation } from 'react-i18next'

import { SearchDialog } from '@/components/search'
import { site, withBase } from '@/lib/sites'
import { fumadocsZh } from '@/site-i18n/fumadocs'
import { siteI18n } from '@/site-i18n/instance'
import { SiteI18nProvider } from '@/site-i18n/provider'
/* Side-effect import, not `?url`. Start treats CSS imported this way as a
 * manifest asset of the matched route: `HeadContent` renders its link during
 * SSR, it goes out in the static Early Hints phase, and it can be inlined. A
 * `?url` link in `head()` is discovered only once `head()` runs, which is the
 * later dynamic phase. The stylesheet is still one file for every route — see
 * `src/styles.css` for why the sources are split but the output is not. */
import '../styles.css'

/**
 * Root route for the whole site.
 *
 * `RootProvider` (the TanStack Start flavour from fumadocs-ui) has to wrap the
 * entire app: theme switching, the search dialog and the client-side parts of
 * MDX all come from it.
 *
 * `suppressHydrationWarning` is required: the theme script writes a class onto
 * `<html>` before the first paint, so the DOM necessarily differs from the
 * prerendered markup — that difference is expected, not a bug.
 *
 * Fumadocs' own chrome (search, theme, sidebar, contents) reads the `i18n`
 * translations. `locales` is left unset: with more than one locale and no
 * custom handler, fumadocs prefixes the URL (`/zh/docs/...`), and the docs
 * routes have no locale segment.
 */
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: site.product },
    ],
    links: [
      /* The stylesheet is not listed here: the side-effect import above is what
       * makes Start link it for every route. Adding a `?url` link back would
       * duplicate the stylesheet and move its discovery to the later phase. */
      // The SVG is the source of truth; the two rasters are fallbacks for
      // clients that skip SVG icons (Safari 18 and earlier, pinned-site tiles,
      // feed readers that only fetch /favicon.ico). Regenerate both with
      // `pnpm favicons:generate` after the SVG changes.
      { rel: 'icon', type: 'image/svg+xml', href: withBase('/favicon.svg') },
      { rel: 'icon', type: 'image/x-icon', href: withBase('/favicon.ico'), sizes: '16x16 32x32 48x48' },
      { rel: 'apple-touch-icon', href: withBase('/apple-touch-icon.png'), sizes: '180x180' },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  const { i18n } = useTranslation('site', { i18n: siteI18n })
  const zh = i18n.resolvedLanguage === 'zh'

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="flex min-h-screen flex-col">
        <RootProvider
          search={{ SearchDialog }}
          // Light by default, and no system preference: the site has one
          // intentional look, and following the OS made the same URL render two
          // different ways depending on the visitor's machine.
          theme={{ defaultTheme: 'light', enableSystem: false }}
          i18n={zh ? { locale: 'zh', translations: fumadocsZh } : { locale: 'en' }}
        >
          <SiteI18nProvider>{children}</SiteI18nProvider>
        </RootProvider>
        <Scripts />
      </body>
    </html>
  )
}
