import { IconSprite } from '@/components/shell/IconSprite'
import { useEffect, type ReactNode } from 'react'

import { Copyright } from '@/components/shell/Copyright'
import { DownloadThanks } from '@/components/shell/DownloadThanks'
import { InstallLauncher } from '@/components/shell/InstallLauncher'
import { InstallPicker } from '@/components/shell/InstallPicker'
import { ThemeToggle } from '@/components/shell/ThemeToggle'
import { cls } from '@/components/shell/cls'
import { site, withBase } from '@/lib/sites'

export function IdeShell({
  workspace,
  nav,
  skipHref,
  children,
  filetree,
}: {
  workspace: string
  nav: 'landing' | 'blog' | 'docs' | 'extensions'
  skipHref: string
  children: ReactNode
  filetree?: ReactNode
}) {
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
  return (
    <>
      <IconSprite />

    <a className="skip-link" href={skipHref}>Skip to content</a>

    <div className="window">
    	{/* ══ Title bar ══ */}
    	<header className="titlebar">
    		<span className="wordmark-logo" aria-hidden="true"><svg viewBox="0 0 1024 1024" aria-hidden="true"><path d="M452.4 207.7m-95.3 0a95.3 95.3 0 1 0 190.6 0 95.3 95.3 0 1 0-190.6 0Z" fill="#D0E2FE" /><path d="M122.4 753.2C166.1 500 280.8 407.4 416.5 368.5c170-45.5 319.1-12.6 461.5-80 86.2-40.7 83.4 32.5 81.3 43.7-20 170-111.6 330-302.6 406.8-207.9 82.6-414.1-71.6-562.6 170a7.5 7.5 0 0 1-5.7 2.8H70a6.3 6.3 0 0 1-5-2.8 6.1 6.1 0 0 1-0.7-5.7A795.6 795.6 0 0 1 304.8 620a1160 1160 0 0 1 330.7-163.6c10-2.8 5.7-18.5-4.2-17.1a978.1 978.1 0 0 0-268.5 99.1 800 800 0 0 0-240 214.8" fill="#3F86FF" /><path d="M768 512m-32 0a32 32 0 1 0 64 0 32 32 0 1 0-64 0Z" fill="#FFFFFF" /></svg></span>
    		<div className="scope">
    			<span className="scope-crumbs">
    				<span className="scope-project">Luminous</span>
    				<svg className="i" aria-hidden="true"><use href="#i-chevron-right" /></svg>
    				<span className="scope-name">{workspace}</span>
    			</span>
    			<span className="scope-branch">
    				<svg className="i" aria-hidden="true"><use href="#i-branch" /></svg>
    				workspace/{workspace} · from main
    			</span>
    		</div>
    		<div className="titlebar-right">
    			<a
    				className="chrome-btn gh-btn"
    				href={site.github}
    				aria-label="Luminous on GitHub"
    			>
    				<svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>
    				<span className="gh-stars" id="gh-stars" hidden></span>
    			</a>
    			<a className="chrome-btn discord-btn" href="https://thinkrail.ai/discord" aria-label="Join our Discord">
    				<svg className="i i-fill" aria-hidden="true"><use href="#i-discord" /></svg>
    			</a>
    			<InstallLauncher placement="titlebar" />
    			<ThemeToggle />
    			<button type="button" className="chrome-btn nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="rail-right" aria-label="Open file tree">
    				<svg className="i" aria-hidden="true"><use href="#i-menu" /></svg>
    			</button>
    		</div>
    		<div className="install-popover" id="install-popover" popover="auto" role="dialog" aria-labelledby="install-popover-title" data-install-popover>
    			<p className="install-popover-title"><span id="install-popover-title">Install Luminous</span> <small>free · open source</small></p>
    			<InstallPicker idPrefix="header" />
    			<div className="install-popover-foot">
    				<a href={site.github} target="_blank" rel="noopener noreferrer">
    					<svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>
    					Star on GitHub
    				</a>
    				<a href="https://thinkrail.ai/discord" target="_blank" rel="noopener noreferrer">
    					<svg className="i i-fill" aria-hidden="true"><use href="#i-discord" /></svg>
    					Questions? Join Discord
    				</a>
    			</div>
    		</div>
    	</header>

    	<div className="cols">
    		{/* ══ Left rail: projects ══ */}
    		<aside className="rail-left" aria-label="Projects">
    			<div className="rail-left-nav">
    				<div className="rail-heading">Projects <svg className="i" aria-hidden="true"><use href="#i-plus" /></svg></div>
    				<div className="tree">
    					<div className="tree-row active">
    						<svg className="i" aria-hidden="true"><use href="#i-chevron-down" /></svg>
    						<svg className="i" aria-hidden="true"><use href="#i-folder" /></svg>
    						<span>Luminous</span>
    					</div>
    					<div className="tree-row workspace active">
    						<svg className="i" aria-hidden="true"><use href="#i-branch" /></svg>
    						<span>site</span>
    					</div>
    					<a
    						className={cls(["tree-row", "page", { selected: nav === "landing" }])}
    						href={withBase("/")}
    						aria-current={nav === "landing" ? "page" : undefined}
    					>
    						<svg className="i" aria-hidden="true"><use href="#i-file" /></svg>
    						<span>Landing</span>
    					</a>
    					<a
    						className={cls(["tree-row", "page", { selected: nav === "blog" }])}
    						href={withBase("/blog/")}
    						aria-current={nav === "blog" ? "page" : undefined}
    					>
    						<svg className="i" aria-hidden="true"><use href="#i-file-text" /></svg>
    						<span>Blog</span>
    					</a>
    					<a
    						className={cls(["tree-row", "page", { selected: nav === "docs" }])}
    						href={withBase("/docs/")}
    						aria-current={nav === "docs" ? "page" : undefined}
    					>
    						<svg className="i" aria-hidden="true"><use href="#i-book" /></svg>
    						<span>Docs</span>
    					</a>
    					<a
    						className={cls(["tree-row", "page", { selected: nav === "extensions" }])}
    						href={withBase("/extensions/")}
    						aria-current={nav === "extensions" ? "page" : undefined}
    					>
    						<svg className="i" aria-hidden="true"><use href="#i-blocks" /></svg>
    						<span>Extensions</span>
    					</a>
    				</div>
    			</div>
    			<div className="rail-note" id="rail-note">
    				<svg className="rail-note-icon" aria-hidden="true"><use href="#i-info" /></svg>
    				<p>A workspace is a <code>git worktree</code>: its own branch, files, terminals, and chats.</p>
    				<button type="button" className="rail-note-dismiss" id="rail-note-dismiss">Understood</button>
    			</div>

    		</aside>

    		{/* ══ Center column: the page's content (landing: tab strip + editor; blog: editor) ══ */}
    		<div className="center">
    			{children}
    		</div>

    		{/* ══ Right rail: file tree + terminal ══ */}
    		<aside className="rail-right" id="rail-right" aria-label="Files and terminal">
    			<div className="rail-tabs" data-mock-hint="Want the real thing?" data-mock-label="Files and terminal tabs — a static mock">
    				<span className="rail-tab dim" title="In the app: the worktree's spec graph">Specs</span>
    				<span className="rail-tab active">Files</span>
    				<span className="rail-tab dim" title="In the app: the live git diff">Changes</span>
    				<span className="rail-tab dim" title="In the app: run hooks">Hooks</span>
    			</div>
    			<nav className="filetree" aria-label="Files">
    				{filetree}
    			</nav>
    			<div className="terminal">
    				<div className="terminal-head">
    					<span className="terminal-label">Terminal</span>
    					<button type="button" className="term-replay" data-term-replay hidden>Replay</button>
    				</div>
    				<pre className="term-screen" id="term-screen"><span className="term-line"><span className="term-prompt">❯</span> luminous ask &quot;headache after ibuprofen?&quot;</span><span className="term-out">⬥ records · 12 sparse entries · 7 days</span><span className="term-out">⬥ hypergraph · ibuprofen → CYP2C9 · 3 paths</span><span className="term-out">✓ 2 findings · coverage 78%</span></pre>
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
