import { createFileRoute } from '@tanstack/react-router'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { site, socialPreviewImage } from '@/lib/sites'
import { pageTitle, usePageTitle } from '@/site-i18n/pageTitle'

const title = pageTitle('title.about')
const description = 'The person behind Luminous and Lucent.'

const files = [
  { href: '/personal/', label: 'README.md' },
  { href: '/blog/from-health-assistant-to-luminous/', label: 'devlog.md' },
  { href: '/personal/#contact', label: 'CONTACT' },
]

export const Route = createFileRoute('/personal/')({
  head: () => ({
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'profile' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: `${site.origin}/personal/` },
      { property: 'og:image', content: socialPreviewImage },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'canonical', href: `${site.origin}/personal/` }],
  }),
  component: PersonalPage,
})

/**
 * The personal project's page.
 *
 * Same skeleton as the landing page — kicker, title, lede, then sections with an
 * anchor each — because "the site is an IDE" only reads as structure if both
 * projects share the frame. What differs is the subject: this page is about the
 * person, so the agent's promises have no place here.
 *
 * Sections carry `id`s so the files rail on the right can link into them, which
 * is the same contract the landing page uses.
 */
function PersonalPage() {
  usePageTitle('title.about')

  return (
    <ShellLayout workspace="whoami" nav="about" files={files}>
      <section className="personal-section hero" id="readme" data-file="README.md">
        <p className="file-comment">{'<!-- README.md -->'}</p>
        <p className="hero-kicker" />
        <h1 className="hero-title" />
        <p className="hero-lede" />
      </section>

      <section className="personal-section" id="work" data-file="work.md">
        <p className="file-comment">{'<!-- work.md -->'}</p>
        <h2 />
        <p />
      </section>

      <section className="personal-section" id="background" data-file="background.md">
        <p className="file-comment">{'<!-- background.md -->'}</p>
        <h2 />
        <p />
      </section>

      <section className="personal-section" id="contact" data-file="CONTACT">
        <p className="file-comment">{'<!-- CONTACT -->'}</p>
        <h2 />
        <p />
        <p className="personal-actions" />
      </section>
    </ShellLayout>
  )
}
