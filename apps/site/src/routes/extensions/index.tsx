import { createFileRoute } from '@tanstack/react-router'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { site, socialPreviewImage, withBase } from '@/lib/sites'
import { pageTitle, usePageTitle } from '@/site-i18n/pageTitle'

const files = [{ href: withBase('/extensions/'), label: 'README.md' }]

const title = pageTitle('title.extensions')
const description =
  'Luminous works with MCP servers and skills. Connect the tools you already use, or teach it a workflow of your own.'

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
            Connect the tools you already use, or teach it a workflow of your own.
          </p>
        </header>

        <p className="ext-lede">
          Luminous keeps its own abilities small on purpose. When you need something it
          was not built for, you add it: a connector to a tool that lives elsewhere, or a
          skill that tells it how you work. Nothing has to be compiled in, and nothing
          ships that you did not ask for.
        </p>

        <div className="ext-pillars">
          <article className="ext-pillar">
            <h2 className="ext-pillar-title">Connectors</h2>
            <p className="ext-pillar-text">
              Reach out to an MCP server you already run or trust: a map service, an issue
              tracker, a calendar. Luminous reads what that server offers and calls it when
              it helps. Remote connections can ask for an explicit confirmation, so nothing
              reaches the outside world without your say.
            </p>
            <p className="ext-pillar-meta">Remote, permissioned, revocable</p>
          </article>

          <article className="ext-pillar">
            <h2 className="ext-pillar-title">Skills</h2>
            <p className="ext-pillar-text">
              Hand Luminous a written procedure, plain text and nothing else. It picks the
              skill up when the moment calls for it and follows your steps, so the way you
              handle a case becomes something the next case can reuse.
            </p>
            <p className="ext-pillar-meta">Plain text, no credentials</p>
          </article>
        </div>

        <p className="ext-close">
          Both are yours to keep, and both stay outside the app until you install them.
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
