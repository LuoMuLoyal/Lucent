import { createFileRoute } from '@tanstack/react-router'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { site, socialPreviewImage, withBase } from '@/lib/sites'
import { pageTitle, usePageTitle } from '@/site-i18n/pageTitle'

const files = [{ href: withBase('/extensions/'), label: 'README.md' }]

const title = pageTitle('title.extensions')
const description =
  'Install official plugins, connect MCP servers you already use, or add a skill to teach Luminous a workflow.'

export const Route = createFileRoute('/extensions/')({
  head: () => ({
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: `${site.origin}/extensions/` },
      { property: 'og:image', content: socialPreviewImage },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'canonical', href: `${site.origin}/extensions/` }],
  }),
  component: ExtensionsPage,
})

function ExtensionsPage() {
  usePageTitle('title.extensions')

  return (
    <ShellLayout workspace="extensions" nav="extensions" files={files}>
      <section className="ext-page">
        <header className="blog-index-header">
          <h1 className="blog-index-title">Extend Luminous</h1>
          <p className="blog-index-subtitle">
            Add official plugins, connect the tools you already use, or teach it a workflow
            of your own.
          </p>
        </header>

        <p className="ext-lede">
          Luminous is a composable personal agent. Its built-in abilities are limited on
          purpose. When you need something it does not cover, you can enable an official
          plugin in Settings, connect to an MCP server you already run, or add a skill that
          describes how a task should be done. Each one stays inactive until you choose it.
        </p>

        <div className="ext-pillars">
          <article className="ext-pillar">
            <h2 className="ext-pillar-title">Plugins</h2>
            <p className="ext-pillar-text">
              Settings shows the official plugins that fit your app version. A plugin can add
              widgets to the Record catalog, apply a layout template, bring a rule pack, preset
              a connector or skill, or register a server-side tool for the assistant. Enabling
              one shows the permissions it needs first; turning it off hides what it added,
              and you can enable it again later.
            </p>
            <p className="ext-pillar-meta">Official directory, permissions before enable</p>
          </article>

          <article className="ext-pillar">
            <h2 className="ext-pillar-title">Connectors</h2>
            <p className="ext-pillar-text">
              Connect an MCP server you already run or trust, such as a map service, an issue
              tracker or a calendar. Luminous reads the tools that server offers and calls them
              when a task needs them. A remote connection can require explicit confirmation before
              a call leaves the app.
            </p>
            <p className="ext-pillar-meta">Remote, permissioned, revocable</p>
          </article>

          <article className="ext-pillar">
            <h2 className="ext-pillar-title">Skills</h2>
            <p className="ext-pillar-text">
              A skill is a written procedure in plain text, with no credentials. Luminous follows
              it when a task matches, so a process you work out once can be used again.
            </p>
            <p className="ext-pillar-meta">Plain text, no credentials</p>
          </article>
        </div>

        <p className="ext-close">
          Plugins, connectors and skills are managed inside Luminous; nothing takes effect until
          you enable or add it.
        </p>

        <div className="ext-actions">
          <a className="btn btn-primary" href="/docs/build-an-extension">
            Read the guide
          </a>{' '}
          <a className="btn" href="/docs/extension-reference">
            Browse the reference
          </a>
        </div>
      </section>
    </ShellLayout>
  )
}
