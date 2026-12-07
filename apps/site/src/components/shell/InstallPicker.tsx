import { desktopInstallerPlatforms, installCommands, windowsShellLabels } from '@/lib/install/installCommands'

import { cls } from '@/components/shell/cls'

export function InstallPicker({ idPrefix }: { idPrefix: string }) {
  return (
<div className={cls(["install-picker", `install-picker-${idPrefix}`])} data-install-picker={idPrefix}>
	<div className="install-frame">
		<div className="install-tabs">
			<div className="install-os-tabs" role="tablist" aria-label="Choose your operating system">
				{desktopInstallerPlatforms.map(({ id, label }) => (
					<button
						type="button"
						className="install-tab"
						role="tab"
						id={`${idPrefix}-install-${id}-tab`}
						aria-controls={`${idPrefix}-install-${id}`}
						aria-selected={id === "linux" ? "true" : "false"}
						tabIndex={id === "linux" ? undefined : -1}
						data-install-platform={id}
					>
						{label}
					</button>
				))}
			</div>
		</div>
		{desktopInstallerPlatforms.map(({ id, label, detail, downloads }) => (
			<div
				className="install-panel"
				id={`${idPrefix}-install-${id}`}
				role="tabpanel"
				aria-labelledby={`${idPrefix}-install-${id}-tab`}
				data-install-panel={id}
			>
				<p className="install-fallback-heading">{label}</p>
				<div className="desktop-install">
					<span className="desktop-install-detail">{detail}</span>
					<div className="desktop-install-actions">
						{downloads.map((download) => (
							<a className="btn btn-primary desktop-download-link" href={download.href} aria-label={`${download.label} for ${label}: ${detail}`}>
								{download.label} ↓
							</a>
						))}
					</div>
				</div>
				<details className="cli-disclosure">
					<summary>Browser UI via command line</summary>
					<div className="cli-disclosure-body">
						<p className="browser-ui-note">Install the local launcher; run <code>thinkrail</code> to open the browser UI.</p>
						{id === "windows" && (
							<div className="windows-shell-tabs" role="tablist" aria-label="Choose your Windows shell">
								<button type="button" className="windows-shell-tab" role="tab" id={`${idPrefix}-shell-powershell-tab`} aria-controls={`${idPrefix}-shell-powershell`} aria-selected="true" data-windows-shell="powershell">{windowsShellLabels.powershell}</button>
								<button type="button" className="windows-shell-tab" role="tab" id={`${idPrefix}-shell-cmd-tab`} aria-controls={`${idPrefix}-shell-cmd`} aria-selected="false" tabIndex={-1} data-windows-shell="cmd">{windowsShellLabels.cmd}</button>
								<button type="button" className="windows-shell-tab" role="tab" id={`${idPrefix}-shell-wsl-tab`} aria-controls={`${idPrefix}-shell-wsl`} aria-selected="false" tabIndex={-1} data-windows-shell="wsl">{windowsShellLabels.wsl}</button>
							</div>
						)}
					{id === "windows" ? (
						<div className="windows-shell-picker">
							<div className="windows-shell-panel" id={`${idPrefix}-shell-powershell`} role="tabpanel" aria-labelledby={`${idPrefix}-shell-powershell-tab`} data-windows-shell-panel="powershell">
								<p className="install-fallback-heading">{windowsShellLabels.powershell}</p>
								<div className="install-line">
									<code data-install-command tabIndex={0}>{installCommands.windows.powershell}</code>
									<button type="button" className="copy-btn" data-copy={installCommands.windows.powershell} aria-label="Copy PowerShell install command">
										<svg className="i" aria-hidden="true"><use href="#i-copy" /></svg>
										<svg className="i i-done" aria-hidden="true"><use href="#i-check" /></svg>
									</button>
								</div>
							</div>
							<div className="windows-shell-panel" id={`${idPrefix}-shell-cmd`} role="tabpanel" aria-labelledby={`${idPrefix}-shell-cmd-tab`} data-windows-shell-panel="cmd">
								<p className="install-fallback-heading">{windowsShellLabels.cmd}</p>
								<div className="install-line">
									<code data-install-command tabIndex={0}>{installCommands.windows.cmd}</code>
									<button type="button" className="copy-btn" data-copy={installCommands.windows.cmd} aria-label="Copy Command Prompt (cmd) install command">
										<svg className="i" aria-hidden="true"><use href="#i-copy" /></svg>
										<svg className="i i-done" aria-hidden="true"><use href="#i-check" /></svg>
									</button>
								</div>
							</div>
							<div className="windows-shell-panel" id={`${idPrefix}-shell-wsl`} role="tabpanel" aria-labelledby={`${idPrefix}-shell-wsl-tab`} data-windows-shell-panel="wsl">
								<p className="install-fallback-heading">{windowsShellLabels.wsl}</p>
								<div className="install-line">
									<code data-install-command tabIndex={0}>{installCommands.windows.wsl}</code>
									<button type="button" className="copy-btn" data-copy={installCommands.windows.wsl} aria-label="Copy WSL install command">
										<svg className="i" aria-hidden="true"><use href="#i-copy" /></svg>
										<svg className="i i-done" aria-hidden="true"><use href="#i-check" /></svg>
									</button>
								</div>
							</div>
						</div>
					) : (
						<div className="install-line">
							<code data-install-command tabIndex={0}>{installCommands[id]}</code>
							<button type="button" className="copy-btn" data-copy={installCommands[id]} aria-label={`Copy ${label} CLI install command`}>
								<svg className="i" aria-hidden="true"><use href="#i-copy" /></svg>
								<svg className="i i-done" aria-hidden="true"><use href="#i-check" /></svg>
							</button>
						</div>
						)}
					</div>
				</details>
			</div>
		))}
	</div>
</div>
  )
}
