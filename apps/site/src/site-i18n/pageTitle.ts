import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { siteI18n } from './instance'

/**
 * Page titles, for the two places a title has to exist.
 *
 * `Route.head` writes the prerendered `<title>`. It runs outside the React tree
 * and, at build time, outside a browser, so it cannot use a hook — it reads the
 * singleton, which is English until a visitor picks something else. That is
 * also the wanted default: the static HTML ships English.
 *
 * The hook keeps the live tab in sync afterwards. Switching language does not
 * re-evaluate a route's `head`, so without it the tab would stay in whichever
 * language the page was first rendered in.
 */
export type PageTitleKey =
  | 'title.home'
  | 'title.blog'
  | 'title.extensions'
  | 'title.about'
  | 'title.album'

/** Title for a prerendered `head`, in the instance's current language. */
export function pageTitle(key: PageTitleKey): string {
  return siteI18n.t(key)
}

/**
 * Any other string a `head` needs, for the same reason: `head` has no hooks.
 *
 * The keys passed here are the plain-text ones — `home.description` rather
 * than `home.lede`, because a meta description carries no markup.
 */
export function siteText(key: string): string {
  return siteI18n.t(key)
}

/** Keep `document.title` in step with the visitor's language. */
export function usePageTitle(key: PageTitleKey): void {
  const { t, i18n } = useTranslation('site')

  useEffect(() => {
    document.title = t(key)
  }, [t, key, i18n.resolvedLanguage])
}
