import { installCommands } from '@/lib/install/installCommands'

const cliTabs = [
  {
    id: 'unix',
    label: 'macOS / Linux / WSL',
    command: installCommands.macos,
    copyLabel: 'Copy macOS, Linux, and WSL install command',
  },
  {
    id: 'cmd',
    label: 'Windows CMD',
    command: installCommands.windows.cmd,
    copyLabel: 'Copy Windows CMD install command',
  },
  {
    id: 'powershell',
    label: 'Windows PowerShell',
    command: installCommands.windows.powershell,
    copyLabel: 'Copy Windows PowerShell install command',
  },
] as const

export function CliInstall() {
  return (
<div className="cli-install" data-cli-install>
	<div className="install-frame">
		<div className="install-tabs">
			<div className="install-os-tabs" role="tablist" aria-label="Choose an install command">
				{
					cliTabs.map((tab, index) => (
						<button
							key={tab.id}
							type="button"
							className="install-tab"
							role="tab"
							id={`cli-${tab.id}-tab`}
							aria-controls={`cli-${tab.id}`}
							aria-selected={index === 0 ? "true" : "false"}
							tabIndex={index === 0 ? undefined : -1}
							data-cli-tab={tab.id}
						>
							{tab.label}
						</button>
					))
				}
			</div>
		</div>
		{
			cliTabs.map((tab) => (
				<div
					key={tab.id}
					className="install-panel"
					id={`cli-${tab.id}`}
					role="tabpanel"
					aria-labelledby={`cli-${tab.id}-tab`}
					data-cli-panel={tab.id}
				>
					<p className="install-fallback-heading">{tab.label}</p>
					<div className="install-line">
						<code data-install-command tabIndex={0}>
							{tab.command}
						</code>
						<button type="button" className="copy-btn" data-copy={tab.command} aria-label={tab.copyLabel}>
							<svg className="i" aria-hidden="true">
								<use href="#i-copy" />
							</svg>
							<svg className="i i-done" aria-hidden="true">
								<use href="#i-check" />
							</svg>
						</button>
					</div>
				</div>
			))
		}
	</div>
</div>
  )
}
