import { useTranslation } from 'react-i18next'

import { rememberSiteLanguage, siteI18n } from './instance'

const ORDER = ['zh', 'en'] as const

/** The site chrome's language control. Does not change LightRAG's language. */
export function SiteLocaleSwitch() {
  const { t, i18n } = useTranslation('site', { i18n: siteI18n })
  const active = i18n.resolvedLanguage

  return (
    <div role="group" aria-label={t('locale.label')} className="flex items-center gap-2">
      {ORDER.map((language) => (
        <button
          key={language}
          type="button"
          aria-pressed={active === language}
          onClick={() => rememberSiteLanguage(language)}
          className={
            active === language
              ? 'text-sm font-medium text-fd-accent-foreground'
              : 'text-sm text-fd-muted-foreground transition-colors hover:text-fd-accent-foreground'
          }
        >
          {t(language === 'zh' ? 'locale.zh' : 'locale.en')}
        </button>
      ))}
    </div>
  )
}
