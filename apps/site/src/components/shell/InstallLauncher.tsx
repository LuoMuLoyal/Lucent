import { cls } from '@/components/shell/cls'

import { InstallCommand } from '@/components/shell/InstallCommand'

export function InstallLauncher({ placement }: { placement: 'titlebar' | 'post' }) {
  return (
<div className={cls(["install-launch", `install-launch-${placement}`])} data-install-launcher={placement}>
	<InstallCommand />
	<button type="button" className="install-launch-btn" popoverTarget="install-popover" data-install-desktop>
		<svg className="i" aria-hidden="true"><use href="#i-download" /></svg>
		<span className="install-launch-label">Install</span>
		<svg className="i" aria-hidden="true"><use href="#i-chevron-down" /></svg>
	</button>
	<button type="button" className="install-launch-btn install-launch-share" data-send-link data-share-install-link="" hidden>
		<svg className="i" aria-hidden="true"><use href="#i-send" /></svg>
		<svg className="i i-done" aria-hidden="true"><use href="#i-check" /></svg>
		<span className="install-launch-label send-link-label">Send link to my computer</span>
		<span className="install-launch-label send-link-done" aria-live="polite">Link copied</span>
	</button>
</div>
  )
}
