import { createFileRoute } from '@tanstack/react-router'

import { CliInstall } from '@/components/shell/CliInstall'
import { IdeShell } from '@/components/shell/IdeShell'
import { heroDownloadTarget } from '@/lib/install/heroDownload'
import { desktopInstallerPlatforms } from '@/lib/install/installCommands'
import { socialPreviewImage, withBase } from '@/lib/sites'
import { pageTitle, usePageTitle } from '@/site-i18n/pageTitle'

const heroDownload = heroDownloadTarget(undefined, undefined)
const title = pageTitle('title.home')
const description =
  'Open a repo as a project, cut isolated git-worktree workspaces, and pair with the pi coding agent in a real IDE — Monaco tabs, terminals, diffs, concurrent chats, and a spec graph the agent actually reads. Open source, Apache-2.0, a JetBrains InnovationHub project.'
const ogDescription =
  'Git-worktree workspaces, a real editor, terminals, concurrent agent chats, and a spec graph the agent reads. Open source, Apache-2.0.'

export const Route = createFileRoute('/')({
  head: () => ({
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: ogDescription },
      { property: 'og:url', content: 'https://thinkrail.ai/' },
      { property: 'og:image', content: socialPreviewImage },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [
      { rel: 'canonical', href: 'https://thinkrail.ai/' },
      { rel: 'alternate', type: 'application/rss+xml', title: 'Luminous Blog', href: withBase('/blog/rss.xml') },
    ],
  }),
  component: Home,
})

function Home() {
  usePageTitle('title.home')

  return (
<IdeShell workspace="website" nav="landing" skipHref="#readme" filetree={<><a className="ft-row file" href="#readme"><svg className="i" aria-hidden="true"><use href="#i-file" /></svg>README.md</a>
				<a className="ft-row file depth-1" href="#why"><svg className="i" aria-hidden="true"><use href="#i-circle-help" /></svg>WHY ThinkRail</a>
				<a className="ft-row file depth-1" href="#worktrees"><svg className="i" aria-hidden="true"><use href="#i-blocks" /></svg>FEATURES</a>
				<a className="ft-row file depth-2" href="#worktrees"><svg className="i" aria-hidden="true"><use href="#i-git-branch" /></svg>worktrees</a>
				<a className="ft-row file depth-2" href="#editor"><svg className="i" aria-hidden="true"><use href="#i-square-pen" /></svg>editor</a>
				<a className="ft-row file depth-2" href="#agent-chat"><svg className="i" aria-hidden="true"><use href="#i-message-square" /></svg>agent-chat</a>
				<a className="ft-row file depth-2" href="#specs"><svg className="i" aria-hidden="true"><use href="#i-file-text" /></svg>specs</a>
				<a className="ft-row file depth-1" href="#install"><svg className="i" aria-hidden="true"><use href="#i-package" /></svg>INSTALL.md</a>
				<a className="ft-row file depth-1" href="#contributing"><svg className="i" aria-hidden="true"><use href="#i-git-pull-request" /></svg>CONTRIBUTING</a></>}>
			<nav className="tabstrip" aria-label="Editor tabs"></nav>

			<main className="editor" id="editor-scroll" aria-label="Page content">
				{/* ── README.md ─ hero ── */}
				<section className="file-section hero" id="readme" data-file="README.md">
					<p className="file-comment">&lt;!-- README.md --&gt;</p>
					<p className="hero-kicker">
						<span className="pill pill-accent">JetBrains InnovationHub</span>
						<span className="pill">Apache-2.0</span>
						<span className="pill">open source</span>
					</p>
					<h1 className="hero-title">ThinkRail</h1>
					<p className="hero-tagline">The agentic IDE that gets better every time you use it.</p>
					<p className="hero-lede">
						Open a repo as a project. Cut isolated <strong>git-worktree workspaces</strong>. Pair
						with a real agent across Monaco tabs, terminals, and diffs — while your project's
						intent lives in a <strong>spec graph the agent actually reads</strong>.
					</p>
					<div className="send-link" data-send-link hidden>
						<button type="button" className="btn btn-primary send-link-btn" data-share-install-link="readme">
							<span className="send-link-label">Send link to my computer</span>
							<span className="send-link-done" aria-live="polite">Link copied</span>
						</button>
						<p className="send-link-note">ThinkRail runs on macOS, Windows, and Linux.</p>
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
								Other platforms & CLI
								<svg className="i" aria-hidden="true"><use href="#i-chevron-down" /></svg>
							</a>
						</div>
						<a className="btn" href="https://github.com/JetBrains/thinkrail" target="_blank" rel="noopener noreferrer">
							<svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>
							View on GitHub
							<span className="gh-stars" hidden title="GitHub stars">
								<svg className="i" aria-hidden="true"><use href="#i-star" /></svg>
								<span data-gh-stars-count></span>
								<span className="visually-hidden"> stars</span>
							</span>
						</a>
						<a className="btn" href="https://thinkrail.ai/discord" target="_blank" rel="noopener noreferrer">
							<svg className="i i-fill" aria-hidden="true"><use href="#i-discord" /></svg>
							Join our Discord
						</a>
					</div>
				</section>

				{/* ── why.md ── */}
				<section className="file-section" id="why" data-file="why.md">
					<p className="file-comment">&lt;!-- WHY ThinkRail --&gt;</p>
					<h2>Why ThinkRail</h2>
					<div className="beats">
						<div className="beat">
							<h3>Agents deserve worktrees, not your working tree.</h3>
							<p>
								Every workspace is a real <code>git worktree</code> — its own branch, its own
								cwd. Run several agents in parallel; each one's mess stays on its branch, and
								<code>main</code> stays clean until you say otherwise.
							</p>
						</div>
						<div className="beat">
							<h3>Specs are the ground truth.</h3>
							<p>
								ThinkRail is built spec-first, and so are your projects: a connected graph of
								spec files lives beside the code, and the agent reads, searches, and maintains
								it with dedicated tools. Intent survives the session.
							</p>
						</div>
						<div className="beat">
							<h3>A thin host, a real engine.</h3>
							<p>
								The <a href="https://pi.dev"><code>pi</code> coding agent</a>
								runs in-process and owns models, skills, compaction, and cost. ThinkRail owns
								the workspace, the editor, and the wire — it never assembles prompts behind
								your back.
							</p>
						</div>
					</div>
				</section>

				{/* ── features/worktrees.md ── */}
				<section className="file-section" id="worktrees" data-file="features/worktrees.md">
					<p className="file-comment">&lt;!-- FEATURES / worktrees --&gt;</p>
					<h2>Projects &rarr; workspaces</h2>
					<p>
						A project is any local git repo. A workspace is a <code>git worktree</code> cut from
						it — created in one click, listed in the rail, disposable without ceremony.
					</p>
					<pre className="code-block"><code><span className="sx-cm"># one repo, three parallel lines of thought</span>
~/code/my-repo                        <span className="sx-cm">← project</span>
└─ ~/.thinkrail/worktrees/
   ├─ workspace-1   <span className="sx-str">⎇ feature/auth</span>      <span className="sx-cm">agent A building</span>
   ├─ workspace-2   <span className="sx-str">⎇ fix/flaky-test</span>    <span className="sx-cm">agent B fixing</span>
   └─ workspace-3   <span className="sx-str">⎇ spike/ideas</span>       <span className="sx-cm">you, exploring</span></code></pre>
					<ul>
						<li>Own branch + cwd per workspace — files, diffs, terminals, and chats all scope to it.</li>
						<li>Switch workspaces instantly; nothing reloads, nothing leaks across.</li>
						<li>Merge the good one, delete the rest. Your repo never noticed the chaos.</li>
					</ul>
				</section>

				{/* ── features/editor.md ── */}
				<section className="file-section" id="editor" data-file="features/editor.md">
					<p className="file-comment">&lt;!-- FEATURES / editor --&gt;</p>
					<h2>A real IDE around the agent</h2>
					<p>Watch the agent work — or work beside it — without leaving the page.</p>
					<div className="feature-grid">
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-panels-top-left" /></svg> Monaco editor tabs</h3>
							<p>The VS Code editor engine: syntax everywhere, rendered markdown with a source toggle, file tabs per workspace.</p>
						</div>
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-folder-tree" /></svg> Files tree</h3>
							<p>The active worktree at a glance — like the rail on the right of this very page.</p>
						</div>
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-git-branch-plus" /></svg> Changes</h3>
							<p>A live git diff of the workspace branch, so you review the agent's work as it lands.</p>
						</div>
						<div className="feature-card">
							<h3><svg className="i" aria-hidden="true"><use href="#i-square-terminal" /></svg> Terminals</h3>
							<p>Real PTYs scoped to the worktree — run the tests yourself while the agent keeps typing.</p>
						</div>
					</div>
				</section>

				{/* ── features/agent-chat.md ── */}
				<section className="file-section" id="agent-chat" data-file="features/agent-chat.md">
					<p className="file-comment">&lt;!-- FEATURES / agent-chat --&gt;</p>
					<h2>Chats that stream like the engine thinks</h2>
					<p>
						This transcript is a real <code>pi</code> session, captured in ThinkRail while it
						worked on its own repo:
					</p>
					<div className="chat-demo" id="chat-demo">
						<div className="chat-msg user" data-step>
							Quick tour: what is ThinkRail, and what are the three rings of its architecture?
							Keep it brief.
						</div>
						<div className="chat-activity" data-step>
							<svg className="i" aria-hidden="true"><use href="#i-check" /></svg>
							<span>read <code>goal-and-requirements.md</code> · <code>architecture.md</code></span>
						</div>
						<div className="chat-msg assistant">
							<p data-step>
								ThinkRail is the agentic IDE built around the <code>pi</code> coding agent —
								a thin host that runs <code>pi</code> in-process and bridges it to a rich UI,
								while <code>pi</code> owns models, skills, compaction, cost, and session state.
							</p>
							<p data-step>The <strong>three rings</strong>:</p>
							<ol>
								<li data-step>
									<strong>Engine host</strong> (<code>packages/server</code>) —
									<code>createServer()</code> runs an HTTP+WS host plus an
									<code>AgentSessionManager</code>: one in-process <code>pi</code> session per tab.
								</li>
								<li data-step>
									<strong>The wire</strong> (<code>packages/contracts</code>) — the typed,
									versioned protocol between host and UI. Types only.
								</li>
								<li data-step>
									<strong>UI client</strong> (<code>apps/web</code>) — mobile-first React that
									ships independently and dials any host over the wire.
								</li>
							</ol>
						</div>
						<div className="chat-done" data-step>
							<span><svg className="i" aria-hidden="true"><use href="#i-check" /></svg> Done</span>
							<span>5s · 25.9k tok · $0.17</span>
						</div>
						<div className="chat-composer" aria-hidden="true">
							<div className="composer-box">Message the agent… (@ files · / commands · Enter to send)</div>
							<div className="composer-row">
								<span className="chip">Claude Opus 4.8 <svg className="i" aria-hidden="true"><use href="#i-chevron-down" /></svg></span>
								<span className="chip chip-dim">EFFORT&nbsp;<b>Low</b></span>
								<span className="send-btn"><svg className="i" aria-hidden="true"><use href="#i-arrow-up" /></svg></span>
							</div>
						</div>
					</div>
					<ul>
						<li>Several sessions per workspace, streaming concurrently.</li>
						<li>Pick the model per session; tokens and cost tick live in the header.</li>
						<li>Steer a running turn or queue a follow-up — no waiting for the agent to finish.</li>
						<li>Interactive tools: the agent can ask structured questions back, right in the chat.</li>
					</ul>
				</section>

				{/* ── features/specs.md ── */}
				<section className="file-section" id="specs" data-file="features/specs.md">
					<p className="file-comment">&lt;!-- FEATURES / specs --&gt;</p>
					<h2>Specs are first-class</h2>
					<p>
						Every module carries a <code>SPEC.md</code> with frontmatter linking it into a graph —
						goal, architecture, modules, tasks. The bundled <code>pi-spec-graph</code> extension
						gives the agent <code>spec_*</code> tools to search, navigate, and maintain it, and
						the Specs tab renders the live graph of your worktree:
					</p>
					<div className="spec-tree">
						<div className="spec-row depth-0">
							<svg className="i" aria-hidden="true"><use href="#i-book" /></svg>
							<span>ThinkRail — product goal and scope</span>
							<b className="spec-badge badge-accent">main spec</b>
						</div>
						<div className="spec-row depth-1">
							<svg className="i" aria-hidden="true"><use href="#i-fork" /></svg>
							<span>ThinkRail — top-level architecture</span>
							<b className="spec-badge">arch</b>
						</div>
						<div className="spec-row depth-2">
							<svg className="i" aria-hidden="true"><use href="#i-box" /></svg>
							<span>Engine host (server library)</span>
							<b className="spec-badge">module</b>
						</div>
						<div className="spec-row depth-3">
							<svg className="i" aria-hidden="true"><use href="#i-box" /></svg>
							<span>agent — in-process pi sessions</span>
							<b className="spec-badge">submodule</b>
						</div>
						<div className="spec-row depth-2">
							<svg className="i" aria-hidden="true"><use href="#i-box" /></svg>
							<span>Web UI client</span>
							<b className="spec-badge">module</b>
						</div>
					</div>
					<pre className="code-block"><code><span className="sx-punct">---</span>
<span className="sx-prop">id:</span> <span className="sx-str">module-server</span>
<span className="sx-prop">type:</span> <span className="sx-str">module-design</span>
<span className="sx-prop">status:</span> <span className="sx-str">active</span>
<span className="sx-prop">parent:</span> <span className="sx-str">architecture</span>
<span className="sx-punct">---</span></code></pre>
					<p>
						Plain markdown, plain frontmatter, versioned with the code — reading the specs is
						enough to understand an area and formulate the next task. The agent keeps them honest
						as it builds.
					</p>
				</section>

				<section className="file-section" id="install" data-file="INSTALL.md">
					<p className="file-comment">&lt;!-- INSTALL.md --&gt;</p>
					<h2>Install</h2>
					<p>Choose your platform and start working.</p>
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
					<p className="install-linux-note">Linux: extract the archive, run <code>./installer</code>, and check the <a href="https://github.com/JetBrains/thinkrail#install">native library requirements</a>.</p>
					<h3 className="install-cli-heading">Browser UI via command line</h3>
					<p className="browser-ui-note">Install the local launcher, then run <code>thinkrail</code> to open the browser UI.</p>
					<CliInstall />
					<p className="install-fineprint">Requires <code>git</code> and an authenticated <code>pi</code> provider. See <a href="https://github.com/JetBrains/thinkrail/releases">all releases</a> and <a href="https://github.com/JetBrains/thinkrail#install">advanced CLI options</a>.</p>
				</section>

				{/* ── CONTRIBUTING.md ─ footer ── */}
				<section className="file-section footer-section" id="contributing" data-file="CONTRIBUTING.md">
					<p className="file-comment">&lt;!-- CONTRIBUTING --&gt;</p>
					<h2>Open source, spec-first</h2>
					<p>
						ThinkRail is a <a href="https://github.com/JetBrains">JetBrains</a> InnovationHub project,
						licensed <a href="https://github.com/JetBrains/thinkrail/blob/main/LICENSE">Apache-2.0</a>.
						The repo is developed spec-first — the top-level specs are the product's ground truth,
						and this website is itself a module with a <code>SPEC.md</code>.
					</p>
					<nav className="footer-links" aria-label="Project links">
						<a href="https://github.com/JetBrains/thinkrail"><svg className="i i-fill" aria-hidden="true"><use href="#i-github" /></svg>GitHub</a>
						<a href="https://thinkrail.ai/discord"><svg className="i i-fill" aria-hidden="true"><use href="#i-discord" /></svg>Discord</a>
						<a href="https://github.com/JetBrains/thinkrail/issues"><svg className="i" aria-hidden="true"><use href="#i-bug" /></svg>Issues</a>
						<a href="https://github.com/JetBrains/thinkrail/blob/main/CONTRIBUTING.md"><svg className="i" aria-hidden="true"><use href="#i-git-pull-request" /></svg>Contributing</a>
						<a href="https://github.com/JetBrains/thinkrail/blob/main/CODE_OF_CONDUCT.md"><svg className="i" aria-hidden="true"><use href="#i-scale" /></svg>Code of Conduct</a>
						<a href="https://github.com/JetBrains/thinkrail/releases"><svg className="i" aria-hidden="true"><use href="#i-package" /></svg>Releases</a>
					</nav>
				</section>
			</main>

			
		</IdeShell>
  )
}
