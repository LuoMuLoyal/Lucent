import { useTranslation } from 'react-i18next'

import { cls } from '@/components/shell/cls'

import { InstallCommand } from '@/components/shell/InstallCommand'

export function InstallLauncher({ placement }: { placement: 'titlebar' | 'post' }) {
  const { t } = useTranslation('site')
  return (
<div className={cls(["install-launch", `install-launch-${placement}`])} data-install-launcher={placement}>
	<InstallCommand />
	<button type="button" className="install-launch-btn" popoverTarget="install-popover" data-install-desktop>
		<svg className="i" aria-hidden="true"><use href="#i-download" /></svg>
		<span className="install-launch-label">{t('home.installHeading')}</span>
		<svg className="i" aria-hidden="true"><use href="#i-chevron-down" /></svg>
	</button>
	<button type="button" className="install-launch-btn install-launch-share" data-send-link data-share-install-link="" hidden>
		<svg className="i" aria-hidden="true"><use href="#i-send" /></svg>
		<svg className="i i-done" aria-hidden="true"><use href="#i-check" /></svg>
		<span className="install-launch-label send-link-label">{t('home.sendLink')}</span>
		<span className="install-launch-label send-link-done" aria-live="polite">{t('home.linkCopied')}</span>
	</button>
</div>
  )
}
