import { createInstance } from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

import { en, zh } from './messages'

/**
 * localStorage key written by i18next-browser-languagedetector.
 *
 * Outside the `lightrag:` family: the web UI's storage split owns that prefix
 * and must not migrate or overwrite this value.
 */
export const SITE_LANGUAGE_STORAGE_KEY = 'site-language'

/**
 * A private i18next instance.
 *
 * LightRAG initializes the default instance in `src/i18n.ts` and the graph
 * page's labels read that one. Sharing it would make a site language change
 * rewrite the web UI's catalogs, and the other way around. `createInstance`
 * keeps the two subscriptions, the two catalogs and the two fallbacks apart.
 *
 * `lng: 'en'` skips detection during init. The prerender and the first client
 * render both have to be English; the visitor's language is applied after
 * hydration by calling the detector. `supportedLngs` plus `languageOnly` is
 * what maps `zh-CN` and `zh-Hant` onto the one Chinese catalog.
 *
 * `caches` is empty on purpose. i18next writes the active language through
 * the detector on every `changeLanguage`, including this initial `'en'`.
 * Leaving the default cache on would replace a stored choice with English
 * before detection runs. An explicit choice is stored from the switch.
 */
export const siteI18n = createInstance()

void siteI18n.use(LanguageDetector).use(initReactI18next).init({
  resources: {
    en: { site: en },
    zh: { site: zh },
  },
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: ['en', 'zh'],
  nonExplicitSupportedLngs: true,
  load: 'languageOnly',
  ns: ['site'],
  defaultNS: 'site',
  interpolation: { escapeValue: false },
  returnEmptyString: false,
  returnNull: false,
  detection: {
    order: ['localStorage', 'navigator'],
    caches: [],
    lookupLocalStorage: SITE_LANGUAGE_STORAGE_KEY,
  },
})

/** Apply a visitor's choice and store it. Detection itself does not write. */
export function rememberSiteLanguage(language: 'en' | 'zh'): void {
  void siteI18n.changeLanguage(language)
  const detector = siteI18n.services.languageDetector as
    | { cacheUserLanguage?: (lng: string, caches?: string[]) => void }
    | undefined
  detector?.cacheUserLanguage?.(language, ['localStorage'])
}
