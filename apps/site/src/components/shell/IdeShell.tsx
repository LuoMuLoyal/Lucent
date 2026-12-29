import { IconSprite } from '@/components/shell/IconSprite'
import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Copyright } from '@/components/shell/Copyright'
import { DownloadThanks } from '@/components/shell/DownloadThanks'
import { InstallLauncher } from '@/components/shell/InstallLauncher'
import { InstallPicker } from '@/components/shell/InstallPicker'
import { LanguageToggle } from '@/components/shell/LanguageToggle'
import { ThemeToggle } from '@/components/shell/ThemeToggle'
import { cls } from '@/components/shell/cls'
import { PROJECTS, TERMINALS, projectForPage } from '@/lib/shell/projects'
import { site, withBase } from '@/lib/sites'

/**
 * The site's IDE chrome: title bar, project rail, editor pane, files rail,
 * terminal, status bar.
 *
 * `nav` names the page being rendered, and the page id is what the rail uses to
 * decide which project is open — so a route never states its project twice.
 */
export function IdeShell({
  workspace,
  nav,
  skipHref,
  children,
  filetree,
  swarm = false,
}: {
  workspace: string
  nav: string
  skipHref: string
  children: ReactNode
  filetree?: ReactNode
  /** Mount the landing-only cursor/reveal overlay over the editor pane. */
  swarm?: boolean
}) {
  const { t } = useTranslation('site')
  /* The page id decides both the active rail row and which project the page
   * belongs to, so the rail is derived rather than passed in twice. */
  const activeProject = projectForPage(nav)
  const terminal = TERMINALS[activeProject.id]
  useEffect(() => {
    const toggle = document.getElementById('nav-toggle')
    if (!toggle) return
    const narrow = window.matchMedia('(max-width: 840px)')
    const syncLabel = () => {
      toggle.setAttribute('aria-label', narrow.matches ? t('home.openMenu') : t('home.openFiles'))
    }
    syncLabel()
    narrow.addEventListener('change', syncLabel)
    return () => narrow.removeEventListener('change', syncLabel)
  }, [t])
  useEffect(() => {
    const note = document.getElementById('rail-note')
    if (!note) return
    note.classList.add('pending')
    const timer = window.setTimeout(() => note.classList.remove('pending'), 10000)
    return () => window.clearTimeout(timer)
  }, [])
  useEffect(() => {
    void import('@/lib/client/main')
  }, [])
  useEffect(() => {
    if (!swarm) return
    let dispose: (() => void) | undefined
    let cancelled = false
    void import('@/lib/client/swarmCursors')
      .then(({ mountSwarmCursors }) => {
        if (cancelled) return
        const root = document.querySelector<HTMLElement>('.window[data-swarm]')
        if (!root) return
        dispose = mountSwarmCursors(root)
      })
      .catch((error: unknown) => {
        console.warn('[swarm-cursors] failed to load', error)
      })
    return () => {
      cancelled = true
      dispose?.()
    }
  }, [swarm])
  return (
    <>
      <IconSprite />

    <a className="skip-link" href={skipHref}>{t('home.skip')}</a>

    <div className="window" data-swarm={swarm ? 'true' : undefined}>
    	{/* ══ Title bar ══ */}
    	<header className="titlebar">
    		<span className="wordmark-logo" aria-hidden="true"><svg viewBox="0 0 1024 1024" aria-hidden="true"><path d="M452.4 207.7m-95.3 0a95.3 95.3 0 1 0 190.6 0 95.3 95.3 0 1 0-190.6 0Z" fill="#D0E2FE" /><path d="M122.4 753.2C166.1 500 280.8 407.4 416.5 368.5c170-45.5 319.1-12.6 461.5-80 86.2-40.7 83.4 32.5 81.3 43.7-20 170-111.6 330-302.6 406.8-207.9 82.6-414.1-71.6-562.6 170a7.5 7.5 0 0 1-5.7 2.8H70a6.3 6.3 0 0 1-5-2.8 6.1 6.1 0 0 1-0.7-5.7A795.6 795.6 0 0 1 304.8 620a1160 1160 0 0 1 330.7-163.6c10-2.8 5.7-18.5-4.2-17.1a978.1 978.1 0 0 0-268.5 99.1 800 800 0 0 0-240 214.8" fill="#3F86FF" /><path d="M768 512m-32 0a32 32 0 1 0 64 0 32 32 0 1 0-64 0Z" fill="#FFFFFF" /></svg></span>
    		<div className="scope">
    			<span className="scope-crumbs">
    				<span className="scope-project">{t(activeProject.labelKey)}</span>
    				<svg className="i" aria-hidden="true"><use href="#i-chevron-right" /></svg>
    				<span className="scope-name">{workspace}</span>
    			</span>
    			<span className="scope-branch">
    				<svg className="i" aria-hidden="true"><use href="#i-branch" /></svg>
    				{t('home.scopeBranch', { workspace })}
    			</span>
    		</div>
    		<div className="titlebar-right">
    			<a
    				className="chrome-btn gh-btn"
    				href={site.github}
    				aria-label={t('home.githubAria')}
    			>
    				<svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>
    				<span className="gh-stars" id="gh-stars" hidden></span>
    			</a>
    			<a className="chrome-btn mail-btn" href={`mailto:${site.email}`} aria-label={`${t('home.email')} ${site.email}`}>
    				<svg className="i" aria-hidden="true"><use href="#i-mail" /></svg>
    			</a>
    			<InstallLauncher placement="titlebar" />
    			<LanguageToggle />
    			<ThemeToggle />
    			<button type="button" className="chrome-btn nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="rail-right" aria-label={t('home.openFiles')}>
    				<svg className="i" aria-hidden="true"><use href="#i-menu" /></svg>
    			</button>
    		</div>
    		<div className="install-popover" id="install-popover" popover="auto" role="dialog" aria-labelledby="install-popover-title" data-install-popover>
    			<p className="install-popover-title"><span id="install-popover-title">{t('home.installPopover')}</span> <small>{t('home.installFree')}</small></p>
    			<InstallPicker idPrefix="header" />
    			<div className="install-popover-foot">
    				<a href={site.github} target="_blank" rel="noopener noreferrer">
    					<svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>
    					{t('home.starGithub')}
    				</a>
    				<a href={`mailto:${site.email}`}>
    					<svg className="i" aria-hidden="true"><use href="#i-mail" /></svg>
    					{t('home.questionsEmail')}
    				</a>
    			</div>
    		</div>
    	</header>

    	<div className="cols">
    		{/* ══ Left rail: projects ══ */}
    		<aside className="rail-left" aria-label={t('home.projects')}>
    			<div className="rail-left-nav">
    				<div className="rail-heading">{t('home.projects')} <svg className="i" aria-hidden="true"><use href="#i-plus" /></svg></div>
    				<div className="tree">
    					{PROJECTS.map((project) => {
    						const open = project.id === activeProject.id
    						return (
    							<div key={project.id} className="tree-project">
    								<a
    									className={cls(["tree-row", "project", { active: open }])}
    									href={withBase(project.pages[0]?.href ?? '/')}
    									aria-current={open ? 'true' : undefined}
    								>
    									<svg className="i" aria-hidden="true"><use href={open ? '#i-chevron-down' : '#i-chevron-right'} /></svg>
    									<svg className="i" aria-hidden="true"><use href="#i-folder" /></svg>
    									<span>{t(project.labelKey)}</span>
    								</a>
    								{open && (
    									<>
    										<div className="tree-row workspace active">
    											<svg className="i" aria-hidden="true"><use href="#i-branch" /></svg>
    											<span>{project.workspace}</span>
    										</div>
    										{project.pages.map((page) => (
    											<a
    												key={page.id}
    												className={cls(["tree-row", "page", { selected: nav === page.id }])}
    												href={withBase(page.href)}
    												aria-current={nav === page.id ? 'page' : undefined}
    											>
    												<svg className="i" aria-hidden="true"><use href={page.icon} /></svg>
    												<span>{t(page.labelKey)}</span>
    											</a>
    										))}
    									</>
    								)}
    							</div>
    						)
    					})}
    				</div>
    			</div>
    			<div className="rail-note" id="rail-note">
    				<svg className="rail-note-icon" aria-hidden="true"><use href="#i-info" /></svg>
    				<p>{t('home.layoutBody')}</p>
    				<button type="button" className="rail-note-dismiss" id="rail-note-dismiss">{t('home.understood')}</button>
    			</div>

    		</aside>

    		{/* ══ Center column: the page's content (landing: tab strip + editor; blog: editor) ══ */}
    		<div className="center">
    			{children}
    		</div>

    		{/* ══ Right rail: file tree + terminal ══ */}
    		<aside className="rail-right" id="rail-right" aria-label={t('home.filesTerminal')}>
    			<nav className="drawer-nav" aria-label={t('home.projects')}>
    				{activeProject.pages.map((page) => (
    					<a
    						key={page.id}
    						className={cls(["tree-row", { selected: nav === page.id }])}
    						href={withBase(page.href)}
    						aria-current={nav === page.id ? "page" : undefined}
    					>
    						<svg className="i" aria-hidden="true"><use href={page.icon} /></svg>
    						<span>{t(page.labelKey)}</span>
    					</a>
    				))}
    			</nav>
    			<div className="rail-tabs" data-mock-hint={t('home.mockHint')} data-mock-label={t('home.mockLabel')}>
    				<span className="rail-tab dim" title={t('home.railGraph')}>{t('home.graph')}</span>
    				<span className="rail-tab active">{t('home.files')}</span>
    				<span className="rail-tab dim" title={t('home.railLayout')}>{t('home.layout')}</span>
    				<span className="rail-tab dim" title={t('home.railAssistant')}>{t('home.assistant')}</span>
    			</div>
    			<nav className="filetree" aria-label={t('home.files')}>
    				{filetree}
    			</nav>
    			<div className="terminal">
    				<div className="terminal-head">
    					<span className="terminal-label">{t('home.terminal')}</span>
    					<button type="button" className="term-replay" data-term-replay hidden>{t('home.replay')}</button>
    				</div>
    				<pre className="term-screen" id="term-screen"><span className="term-line"><span className="term-prompt">❯</span> {terminal.command}</span>{terminal.output.map((line) => <span key={line} className="term-out">{line}</span>)}</pre>
    			</div>
    		</aside>
    		<div className="rail-backdrop" id="rail-backdrop" hidden></div>
    	</div>

    	<DownloadThanks />

    	{/* ══ Status bar ══ */}
    	<footer className="statusbar">
    		<span className="sb-item"><Copyright /></span>
    	</footer>
    </div>
    </>
  )
}
