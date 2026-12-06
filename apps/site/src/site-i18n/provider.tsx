import { useEffect } from 'react'
import { I18nextProvider } from 'react-i18next'

import { syncDocumentLanguage } from '@/lib/documentLanguage'

import { siteI18n } from './instance'

/**
 * Site chrome translations.
 *
 * Mount this above the TanStack routes and nowhere in the LightRAG entries.
 * The graph viewer brings its own provider for the default i18next instance;
 * without that inner provider this one would catch `useTranslation()` there
 * and the graph labels would render as raw keys.
 *
 * Detection runs here, after hydration, so the prerendered English markup and
 * the first client render stay the same. `changeLanguage()` with no argument
 * asks the detector (stored choice, then the browser) and writes the result
 * back through the same plugin.
 */
export function SiteI18nProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    void siteI18n.changeLanguage()
    return syncDocumentLanguage(siteI18n)
  }, [])

  return <I18nextProvider i18n={siteI18n}>{children}</I18nextProvider>
}
