import { installCommandFor } from '@/lib/install/installCommands'

export function InstallCommand() {
  const command = installCommandFor(undefined)
  return (
<span className="install-cmd" data-install-cmd data-install-desktop>
	<span className="install-cmd-prompt" aria-hidden="true">$</span>
	<code className="install-cmd-text" data-install-cmd-text title={command}>{command}</code>
	<button type="button" className="copy-btn install-cmd-copy" data-copy={command} aria-label="Copy install command">
		<svg className="i" aria-hidden="true"><use href="#i-copy" /></svg>
		<svg className="i i-done" aria-hidden="true"><use href="#i-check" /></svg>
	</button>
</span>
  )
}
