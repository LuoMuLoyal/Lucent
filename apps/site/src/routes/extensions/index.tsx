import { createFileRoute } from '@tanstack/react-router'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { loadExtensionCatalog } from '@/lib/extensions/extensionCatalogSource'
import type { ExtensionHalf } from '@/lib/extensions/extensionManifest'
import { site, socialPreviewImage, withBase } from '@/lib/sites'
import { pageTitle, usePageTitle } from '@/site-i18n/pageTitle'

const halfLabels: Record<ExtensionHalf, string> = {
  server: 'MCP',
  web: 'Skill',
}

const files = [
  { href: withBase('/extensions/'), label: 'README.md' },
  { href: withBase('/extensions/catalog.json'), label: 'catalog.json' },
]

const title = pageTitle('title.extensions')
const description =
  'MCP servers and skills for Luminous, listed from npm.'

export const Route = createFileRoute('/extensions/')({
  loader: async () => {
    const { source, catalog } = await loadExtensionCatalog()
    return { source, catalog }
  },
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
  const { source, catalog } = Route.useLoaderData()
  const extensions = catalog.extensions
  const generatedLabel = new Date(catalog.generatedAt).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  })
  const countLabel = `${extensions.length} ${extensions.length === 1 ? 'extension' : 'extensions'}`

  return (
    <ShellLayout workspace="extensions" nav="extensions" files={files}>
      <section className="ext-page" data-extensions data-catalog-source={source}>
        <header className="blog-index-header">
          <h1 className="blog-index-title">Extensions</h1>
          <p className="blog-index-subtitle">
            MCP servers and skills from the community, listed from npm.
          </p>
        </header>

        {source === 'sample' && (
          <p className="ext-notice ext-notice-sample" role="note">
            <strong>Sample data.</strong> This build did not query npm: the cards below come from
            recorded test responses, not real packages. The live list is at{' '}
            <a href={`${site.origin}/extensions/`}>lumi.devluo.com/extensions</a>.
          </p>
        )}

        <p className="ext-notice">
          How MCP servers and skills work is in the{' '}
          <a href="/docs/build-an-extension">guide</a>. Each endpoint is in the{' '}
          <a href="/docs/extension-reference">reference</a>, and the request shapes are in the{' '}
          <a href="/api-reference/">API reference</a>.
        </p>

        {extensions.length === 0 ? (
          <div className="ext-empty">
            <svg className="i ext-empty-icon" aria-hidden="true">
              <use href="#i-blocks" />
            </svg>
            <h2 className="ext-empty-title">No extensions yet</h2>
            <p className="ext-empty-text">
              The endpoints and the rules for installing them are in the docs.
            </p>
            <a className="btn btn-primary" href="/docs/build-an-extension">
              Guide
            </a>{' '}
            <a className="btn" href="/docs/extension-reference">
              Reference
            </a>
          </div>
        ) : (
          <>
            <div className="ext-toolbar">
              <label className="ext-search" data-extension-search-box hidden>
                <svg className="i" aria-hidden="true">
                  <use href="#i-search" />
                </svg>
                <span className="visually-hidden">Search extensions</span>
                <input
                  type="search"
                  placeholder="Search extensions"
                  autoComplete="off"
                  spellCheck={false}
                  data-extension-search-input
                />
              </label>
              <p className="ext-count" data-extension-count aria-live="polite">
                {countLabel}
              </p>
            </div>
            <p className="ext-hint">
              Copy the install name from a card. These are MCP servers and skills published by
              other people.
            </p>
            <div className="ext-grid" data-catalog-entries>
              {extensions.map((entry) => (
                <article
                  key={entry.name}
                  className="ext-card"
                  data-extension-search={[entry.title, entry.name, entry.description, entry.author]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase()}
                >
                  <div className="ext-card-body">
                    <h2 className="ext-card-title">{entry.title ?? entry.name}</h2>
                    <p className="ext-card-meta">
                      {entry.title && <code className="ext-card-name">{entry.name}</code>}
                      <span>v{entry.version}</span>
                    </p>
                    {entry.description && (
                      <p className="ext-card-description">{entry.description}</p>
                    )}
                    {entry.author && <p className="ext-card-author">by {entry.author}</p>}
                    <ul className="ext-card-halves" aria-label="Contributes">
                      {entry.halves.map((half) => (
                        <li key={half} className="blog-tag">
                          {halfLabels[half]}
                        </li>
                      ))}
                    </ul>
                    <div className="install-line ext-card-install">
                      <code className="ext-card-source">{entry.install}</code>
                      <button
                        type="button"
                        className="copy-btn"
                        data-copy={entry.install}
                        aria-label={`Copy install source ${entry.install}`}
                      >
                        <svg className="i" aria-hidden="true">
                          <use href="#i-copy" />
                        </svg>
                        <svg className="i i-done" aria-hidden="true">
                          <use href="#i-check" />
                        </svg>
                      </button>
                    </div>
                    <p className="ext-card-links">
                      <a href={entry.npm}>npm</a>
                      {entry.repository && (
                        <a href={entry.repository} rel="ugc nofollow">
                          Repository
                        </a>
                      )}
                    </p>
                  </div>
                </article>
              ))}
            </div>
            <p className="ext-no-match" data-extension-no-match hidden>
              No extension matches your search.
            </p>
          </>
        )}

        <p className="ext-footnote">
          Catalog generated <time dateTime={catalog.generatedAt}>{generatedLabel} UTC</time> ·{' '}
          <a href="/extensions/catalog.json">catalog.json</a>
        </p>
      </section>
    </ShellLayout>
  )
}