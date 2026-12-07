import { createFileRoute } from '@tanstack/react-router'

import { Landing, siteMetadata } from '@/components/vibecoding'

const canonicalUrl = new URL(siteMetadata.path, siteMetadata.origin)
const ogImageUrl = new URL(siteMetadata.openGraphImagePath, siteMetadata.origin)

export const Route = createFileRoute('/agentic-ide/')({
  head: () => ({
    meta: [
      { title: siteMetadata.title },
      { name: 'description', content: siteMetadata.description },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: siteMetadata.title },
      { property: 'og:description', content: siteMetadata.description },
      { property: 'og:url', content: canonicalUrl.href },
      { property: 'og:image', content: ogImageUrl.href },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:image', content: ogImageUrl.href },
    ],
    links: [
      { rel: 'canonical', href: canonicalUrl.href },
      { rel: 'icon', href: '/vibecoding/favicon.svg', type: 'image/svg+xml' },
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
  component: () => <Landing heroTitle="The agentic IDE that gets better every time you use it." />,
})