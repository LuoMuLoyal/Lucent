import { createFileRoute, useRouterState } from '@tanstack/react-router'
import { Trans, useTranslation } from 'react-i18next'

import { CliInstall } from '@/components/shell/CliInstall'
import { IdeShell } from '@/components/shell/IdeShell'
import { heroDownloadTarget } from '@/lib/install/heroDownload'
import { desktopInstallerPlatforms } from '@/lib/install/installCommands'
import { railEntryIsCurrent } from '@/lib/shell/railCurrent'
import { site, socialPreviewImage, withBase } from '@/lib/sites'
import { pageTitle, siteText, usePageTitle } from '@/site-i18n/pageTitle'

const heroDownload = heroDownloadTarget(undefined, undefined)
const title = pageTitle('title.home')
const description = siteText('home.description')

export const Route = createFileRoute('/')({
  head: () => ({
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: `${site.origin}/` },
      { property: 'og:image', content: socialPreviewImage },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [
      { rel: 'canonical', href: `${site.origin}/` },
      { rel: 'alternate', type: 'application/rss+xml', title: 'Luminous Blog', href: withBase('/blog/rss.xml') },
    ],
  }),
  component: Home,
})

function Home() {
  usePageTitle('title.home')
  const { t } = useTranslation('site')

  /* The rail as data rather than inline JSX: the entries need a current marker
     in the prerendered HTML, and that only works if the list can be walked. */
  const railFiles = [
    { href: '#readme', icon: 'i-file', label: 'README.md', depth: 0 },
    { href: '#why', icon: 'i-circle-help', label: t('home.fileWhy'), depth: 1 },
    { href: '#worktrees', icon: 'i-blocks', label: t('home.fileFeatures'), depth: 1 },
    { href: '#worktrees', icon: 'i-sparkles', label: t('home.fileToday'), depth: 2 },
    { href: '#editor', icon: 'i-square-pen', label: t('home.fileLayout'), depth: 2 },
    { href: '#agent-chat', icon: 'i-message-square', label: t('home.fileAssistant'), depth: 2 },
    { href: '#specs', icon: 'i-file-text', label: t('home.fileGraph'), depth: 2 },
    { href: '#install', icon: 'i-package', label: 'INSTALL.md', depth: 1 },
    { href: '#contributing', icon: 'i-git-pull-request', label: 'CONTRIBUTING', depth: 1 },
  ]
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return (
<IdeShell swarm workspace="site" nav="landing" skipHref="#readme" filetree={railFiles.map((file, index) => {
  const active = railEntryIsCurrent(railFiles, pathname, index)
  return (
    <a
      key={`${file.href}-${file.label}`}
      className={`ft-row file${file.depth ? ` depth-${file.depth}` : ''}${active ? ' active' : ''}`}
      href={file.href}
      aria-current={active ? 'page' : undefined}
    >
      <svg className="i" aria-hidden="true"><use href={`#${file.icon}`} /></svg>
      {file.label}
    </a>
  )
})}>
			<nav className="tabstrip" aria-label="Editor tabs"></nav>

			<main className="editor" id="editor-scroll" aria-label="Page content">
				{/* ── README.md ─ hero ── */}
				<section className="file-section hero" id="readme" data-file="README.md">
					<p className="file-comment">&lt;!-- README.md --&gt;</p>
					<p className="hero-kicker">
						<span className="pill pill-accent">LuoMuLoyal</span>
						<span className="pill">MIT</span>
						<span className="pill">open source</span>
					</p>
					<h1 className="hero-title">Luminous</h1>
					<p className="hero-tagline">{t('home.tagline')}</p>
					<p className="hero-lede">
					<Trans i18nKey="home.lede" ns="site" components={{ strong: <strong /> }} />
					</p>
					<div className="send-link" data-send-link hidden>
						<button type="button" className="btn btn-primary send-link-btn" data-share-install-link="readme">
							<span className="send-link-label">{t('home.sendLink')}</span>
							<span className="send-link-done" aria-live="polite">{t('home.linkCopied')}</span>
						</button>
						<p className="send-link-note">{t('home.platformsNote')}</p>
					</div>
					<div className="hero-ctas">
						<div className="hero-download">
							<a
								className="btn btn-primary"
								href={heroDownload.href}
								data-hero-download
								aria-label={heroDownload.ariaLabel}
							>
								<svg className="i" aria-hidden="true"><use href="#i-download" /></svg>
								<span data-hero-download-label>{heroDownload.label}</span>
							</a>
							<a className="hero-download-other" href="#install">
								{t('home.otherPlatforms')}
								<svg className="i" aria-hidden="true"><use href="#i-chevron-down" /></svg>
							</a>
						</div>
						<a className="btn" href={site.github} target="_blank" rel="noopener noreferrer">
							<svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>
							{t('home.viewGithub')}
							<span className="gh-stars" hidden title="GitHub stars">
								<svg className="i" aria-hidden="true"><use href="#i-star" /></svg>
								<span data-gh-stars-count></span>
								<span className="visually-hidden"> stars</span>
							</span>
						</a>
						<a className="btn" href={`mailto:${site.email}`}>
							<svg className="i" aria-hidden="true"><use href="#i-mail" /></svg>
							{t('home.email')}
						</a>
					</div>
				</section>

				{/* ── why.md ── */}
				<section className="file-section" id="why" data-file="why.md">
					<p className="file-comment">&lt;!-- {t('home.fileWhy')} --&gt;</p>
					<h2>{t('home.fileWhy')}</h2>
					<div className="beats">
						<div className="beat">
							<h3>{t('home.why1Title')}</h3>
							<p>{t('home.why1Body')}</p>
						</div>
						<div className="beat">
							<h3>{t('home.why2Title')}</h3>
							<p>{t('home.why2Body')}</p>
						</div>
						<div className="beat">
							<h3>{t('home.why3Title')}</h3>
							<p>{t('home.why3Body')}</p>
						</div>
					</div>
				</section>

				{/* ── features/worktrees.md ── */}
				<section className="file-section" id="worktrees" data-file="features/worktrees.md">
					<p className="file-comment">&lt;!-- {t('home.fileToday')} --&gt;</p>
					<h2>{t('home.todayTitle')}</h2>
					<p>{t('home.todayBody')}</p>
					<pre className="code-block"><code><span className="sx-cm"># open the app</span>
today                                 <span className="sx-cm">← first screen</span>
└─ what is here
   ├─ suggestion   <span className="sx-str">ready</span>             <span className="sx-cm">with the reason</span>
   ├─ note         <span className="sx-str">this morning</span>      <span className="sx-cm">you wrote it</span>
   └─ one tap      <span className="sx-str">confirm</span>           <span className="sx-cm">when you agree</span></code></pre>
					<ul>
						<li>{t('home.todayItem1')}</li>
						<li>{t('home.todayItem2')}</li>
						<li>{t('home.todayItem3')}</li>
					</ul>
				</section>

				{/* ── features/editor.md ── */}
				<section className="file-section" id="editor" data-file="features/editor.md">
					<p className="file-comment">&lt;!-- {t('home.fileLayout')} --&gt;</p>
					<h2>{t('home.layoutTitle')}</h2>
					<p>{t('home.layoutBody')}</p>
					<div className="feature-grid">
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-panels-top-left" /></svg> {t('home.layout1Title')}</h3>
							<p>{t('home.layout1Body')}</p>
						</div>
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-sparkles" /></svg> {t('home.layout2Title')}</h3>
							<p>{t('home.layout2Body')}</p>
						</div>
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-check" /></svg> {t('home.layout3Title')}</h3>
							<p>{t('home.layout3Body')}</p>
						</div>
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-blocks" /></svg> {t('home.layout4Title')}</h3>
							<p>{t('home.layout4Body')}</p>
						</div>
					</div>
				</section>

				{/* ── features/agent-chat.md ── */}
				<section className="file-section" id="agent-chat" data-file="features/agent-chat.md">
					<p className="file-comment">&lt;!-- {t('home.fileAssistant')} --&gt;</p>
					<h2>{t('home.askTitle')}</h2>
					<p>{t('home.askBody')}</p>
					<div className="chat-demo" id="chat-demo">
						<div className="chat-msg user" data-step>
							{t('home.askUser')}
						</div>
						<div className="chat-activity" data-step>
							<svg className="i" aria-hidden="true"><use href="#i-check" /></svg>
							<span>{t('home.askActivity')}</span>
						</div>
						<div className="chat-msg assistant">
							<p data-step>{t('home.askAnswer')}</p>
						</div>
						<div className="chat-msg user" data-step>
							{t('home.askFollow')}
						</div>
						<div className="chat-msg assistant">
							<p data-step>{t('home.askReply')}</p>
						</div>
						<div className="chat-done" data-step>
							<span><svg className="i" aria-hidden="true"><use href="#i-check" /></svg> {t('home.askDone')}</span>
							<span>{t('home.askConfirm')}</span>
						</div>
						<div className="chat-composer" aria-hidden="true">
							<div className="composer-box">{t('home.askComposer')}</div>
							<div className="composer-row">
								<span className="chip">{t('home.askChip')} <svg className="i" aria-hidden="true"><use href="#i-chevron-down" /></svg></span>
								<span className="chip chip-dim">{t('home.askConfirm')}</span>
								<span className="send-btn"><svg className="i" aria-hidden="true"><use href="#i-arrow-up" /></svg></span>
							</div>
						</div>
					</div>
					<ul>
						<li>{t('home.askItem1')}</li>
						<li>{t('home.askItem2')}</li>
						<li>{t('home.askItem3')}</li>
						<li>{t('home.askItem4')}</li>
					</ul>
				</section>

				{/* ── features/specs.md ── */}
				<section className="file-section" id="specs" data-file="features/specs.md">
					<p className="file-comment">&lt;!-- {t('home.fileGraph')} --&gt;</p>
					<h2>{t('home.threadTitle')}</h2>
					<p>{t('home.threadBody')}</p>
					<div className="spec-tree">
						<div className="spec-row depth-0">
							<svg className="i" aria-hidden="true"><use href="#i-book" /></svg>
							<span>{t('home.thread1')}</span>
							<b className="spec-badge badge-accent">{t('home.thread1Badge')}</b>
						</div>
						<div className="spec-row depth-1">
							<svg className="i" aria-hidden="true"><use href="#i-sparkles" /></svg>
							<span>{t('home.thread2')}</span>
							<b className="spec-badge">{t('home.thread2Badge')}</b>
						</div>
						<div className="spec-row depth-2">
							<svg className="i" aria-hidden="true"><use href="#i-fork" /></svg>
							<span>{t('home.thread3')}</span>
							<b className="spec-badge">{t('home.thread3Badge')}</b>
						</div>
						<div className="spec-row depth-3">
							<svg className="i" aria-hidden="true"><use href="#i-check" /></svg>
							<span>{t('home.thread4')}</span>
							<b className="spec-badge">{t('home.thread4Badge')}</b>
						</div>
						<div className="spec-row depth-2">
							<svg className="i" aria-hidden="true"><use href="#i-blocks" /></svg>
							<span>{t('home.thread5')}</span>
							<b className="spec-badge">{t('home.thread5Badge')}</b>
						</div>
					</div>
					<pre className="code-block"><code><span className="sx-cm"># what it reads before it speaks</span>
<span className="sx-prop">note</span>        <span className="sx-str">this morning</span>
<span className="sx-prop">suggestion</span>  <span className="sx-str">ready</span>
<span className="sx-prop">graph</span>       <span className="sx-str">2 connections</span></code></pre>
					<p>{t('home.threadClose')}</p>
				</section>

				<section className="file-section" id="install" data-file="INSTALL.md">
					<p className="file-comment">&lt;!-- INSTALL.md --&gt;</p>
					<h2>{t('home.installHeading')}</h2>
					<p>
						{t('home.installLead')}{' '}
						<a href={site.web} target="_blank" rel="noopener noreferrer">{t('home.installWeb')}</a>
					</p>
					<div className="desktop-download-list">
						{desktopInstallerPlatforms.map((installer) => (
							<div className="desktop-download-row" data-desktop-platform={installer.id}>
								<div className="desktop-download-row-label">
									<strong className="desktop-download-platform">{installer.label}</strong>
									<span className="desktop-download-compatibility">{installer.detail}</span>
								</div>
								<div className="desktop-download-row-actions">
									{installer.downloads.map((download) => (
										<a className="btn btn-primary" href={download.href} aria-label={`${download.label} for ${installer.label}: ${installer.detail}`}>{download.label} ↓</a>
									))}
								</div>
							</div>
						))}
					</div>
					<p className="install-linux-note">
						<Trans
							i18nKey="home.installLinux"
							ns="site"
							components={{ code: <code />, req: <a href={site.github} /> }}
						/>
					</p>
					<h3 className="install-cli-heading">{t('home.installCli')}</h3>
					<p className="browser-ui-note">{t('home.installCliNote')}</p>
					<CliInstall />
					<p className="install-fineprint"><a href={site.releases}>{t('home.installFine')}</a></p>
				</section>

				{/* ── CONTRIBUTING.md ─ footer ── */}
				<section className="file-section footer-section" id="contributing" data-file="CONTRIBUTING.md">
					<p className="file-comment">&lt;!-- CONTRIBUTING --&gt;</p>
					<h2>{t('home.footerTitle')}</h2>
					<p>
						<Trans
							i18nKey="home.footerBody"
							ns="site"
							components={{
								owner: <a href="https://github.com/LuoMuLoyal" />,
								license: <a href={`${site.github}/blob/main/LICENSE`} />,
								code: <code />,
							}}
						/>
					</p>
					<nav className="footer-links" aria-label={t('home.footerNav')}>
						<a href={site.github}><svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>{t('home.github')}</a>
					<a href={`mailto:${site.email}`}><svg className="i" aria-hidden="true"><use href="#i-mail" /></svg>{t('home.email')}</a>
						<a href={`${site.github}/issues`}><svg className="i" aria-hidden="true"><use href="#i-bug" /></svg>{t('home.footerIssues')}</a>
						<a href={`${site.github}/blob/main/CONTRIBUTING.md`}><svg className="i" aria-hidden="true"><use href="#i-git-pull-request" /></svg>{t('home.footerContributing')}</a>
						<a href={`${site.github}/blob/main/CODE_OF_CONDUCT.md`}><svg className="i" aria-hidden="true"><use href="#i-scale" /></svg>{t('home.footerConduct')}</a>
						<a href={site.releases}><svg className="i" aria-hidden="true"><use href="#i-package" /></svg>{t('home.footerReleases')}</a>
						<a href={site.web} target="_blank" rel="noopener noreferrer"><svg className="i" aria-hidden="true"><use href="#i-panels-top-left" /></svg>{t('home.installWeb')}</a>
					</nav>
				</section>
			</main>

			
		</IdeShell>
  )
}
