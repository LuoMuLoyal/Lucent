import { createFileRoute } from '@tanstack/react-router'

import { Landing, siteMetadata } from '@/components/vibecoding'
import { socialPreviewImage, withBase } from '@/lib/sites'

const canonicalUrl = new URL(siteMetadata.path, siteMetadata.origin)

/**
 * The audience-specific experience.
 *
 * `/agentic-development/` and `/agentic-ide/` are the same page as `/vibecoding/`
 * with a different hero title; both canonicalize back, so they are one search
 * identity rather than three.
 */
export const Route = createFileRoute('/vibecoding/')({
  head: () => ({
    meta: [
      { title: siteMetadata.title },
      { name: 'description', content: siteMetadata.description },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: siteMetadata.title },
      { property: 'og:description', content: siteMetadata.description },
      { property: 'og:url', content: canonicalUrl.href },
      { property: 'og:image', content: socialPreviewImage },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:image', content: socialPreviewImage },
    ],
    links: [
      { rel: 'canonical', href: canonicalUrl.href },
      { rel: 'icon', href: withBase('/vibecoding/favicon.svg'), type: 'image/svg+xml' },
    ],
    scripts: [
      {
        children: `document.documentElement.dataset.enhanced = "true";
window.setTimeout(() => {
  if (document.documentElement.dataset.landingReady !== "true") {
    delete document.documentElement.dataset.enhanced;
  }
}, 3000);`,
      },
    ],
  }),
  component: () => <Landing />,
})