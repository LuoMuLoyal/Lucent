import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { RootProvider } from 'fumadocs-ui/provider/tanstack'

import { SearchDialog } from '@/components/search'
import { site } from '@/lib/sites'
import { SiteI18nProvider } from '@/site-i18n/provider'
import appCss from '../styles.css?url'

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
 */
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: site.product },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="flex min-h-screen flex-col">
        <RootProvider search={{ SearchDialog }}>
          <SiteI18nProvider>{children}</SiteI18nProvider>
        </RootProvider>
        <Scripts />
      </body>
    </html>
  )
}
