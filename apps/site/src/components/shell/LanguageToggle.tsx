import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { rememberSiteLanguage, siteI18n } from '@/site-i18n/instance'
import { cn } from '@/lib/utils'

/**
 * Language menu for the IDE title bar — the shell's counterpart to
 * `SiteLocaleSwitch`, which only the documentation navbar renders.
 *
 * ## Why a menu and not a switch
 *
 * A language is one choice among several, not a boolean. `role="switch"` says
 * "on or off", so a switch would present Chinese as "English turned off" and
 * has no room for a third language. A menu of `menuitemradio` items says what
 * it is, and scales. This is the same shape the console uses for light/dark,
 * and the same reason.
 *
 * ## Why the trigger shows both labels
 *
 * `EN / 中` reads as "these are the two choices" without opening anything. The
 * trigger carries a fixed width so switching cannot reflow a bar that also
 * holds GitHub, email, install and theme.
 *
 * `align="end"` matters: the button is at the right edge, so a menu anchored
 * to its start would overflow the viewport on a phone.
 *
 * `suppressHydrationWarning` is required for the same reason as the theme
 * button: the prerender is always English, so a visitor who chose Chinese gets
 * a different `aria-checked` and check mark than the hydrated DOM.
 */
export function LanguageToggle() {
  const { t, i18n } = useTranslation('site', { i18n: siteI18n })
  const zh = i18n.resolvedLanguage === 'zh'

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="chrome-btn lang-toggle"
          aria-label={t('locale.label')}
          title={t('locale.label')}
          suppressHydrationWarning
        >
          <span className="lang-toggle-label" aria-hidden="true">
            {zh ? '中' : 'EN'}
          </span>
          <svg className="i lang-toggle-caret" aria-hidden="true">
            <use href="#i-chevron-down" />
          </svg>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="lang-menu">
        {(['en', 'zh'] as const).map((language) => (
          <DropdownMenuItem
            key={language}
            onSelect={() => rememberSiteLanguage(language)}
            aria-checked={language === 'en' ? !zh : zh}
            role="menuitemradio"
            className="lang-menu-item"
          >
            <span>{t(language === 'zh' ? 'locale.zh' : 'locale.en')}</span>
            <Check
              size={14}
              className={cn(
                'ms-auto',
                (language === 'zh') === zh ? 'opacity-100' : 'opacity-0',
              )}
            />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
