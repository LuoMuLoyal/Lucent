import { createFileRoute } from '@tanstack/react-router'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { site, socialPreviewImage } from '@/lib/sites'
import { pageTitle, usePageTitle } from '@/site-i18n/pageTitle'

const title = pageTitle('title.about')
const description = 'The person behind Luminous and Lucent.'

/**
 * The files rail, in reading order.
 *
 * Same-page anchors, not routes: all four sections live in one document, so an
 * entry that pointed at `/personal/#contact` would look like a second page. The
 * devlog is the one real link out, and `ShellLayout` deliberately does not mark
 * it current — it is another route, not this file.
 */
const files = [
  { href: '#readme', label: 'README.md' },
  { href: '#work', label: 'work.md' },
  { href: '#background', label: 'background.md' },
  { href: '#contact', label: 'CONTACT' },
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
 * Same skeleton as the landing page — `file-section`s with a `file-comment`
 * above each and a `data-file` name — because "the site is an IDE" only reads as
 * structure if both projects share the frame. What differs is the subject: this
 * page is about the person, so the agent's promises have no place here.
 *
 * The section class is `file-section`, not a private one. The shell already
 * carries the measure, the vertical rhythm, the heading scale and the divider
 * between sections under that name; a second class meant restating them and
 * drifting from them. Keep the same 860px column as Landing — a private
 * max-width recenters the text and the left gutter no longer matches.
 *
 * Every section is a real heading even before its copy exists — an `h1` and
 * three `h2`s with nothing in them read as "heading, heading, heading" to a
 * screen reader and render as an empty page in every other context.
 */
function PersonalPage() {
  usePageTitle('title.about')

  return (
    <ShellLayout workspace="whoami" nav="about" files={files}>
      <section className="file-section personal-section hero" id="readme" data-file="README.md">
        <p className="file-comment">{'<!-- README.md -->'}</p>
        <p className="hero-kicker">
          <span className="pill pill-accent">LuoMuLoyal</span>
        </p>
        <h1 className="hero-title">LuoMuLoyal</h1>
        <p className="hero-lede" />
      </section>

      <section className="file-section personal-section" id="work" data-file="work.md">
        <p className="file-comment">{'<!-- work.md -->'}</p>
        <h2>Work</h2>
        <p />
      </section>

      <section
        className="file-section personal-section"
        id="background"
        data-file="background.md"
      >
        <p className="file-comment">{'<!-- background.md -->'}</p>
        <h2>Background</h2>
        <p />
      </section>

      <section className="file-section personal-section" id="contact" data-file="CONTACT">
        <p className="file-comment">{'<!-- CONTACT -->'}</p>
        <h2>Contact</h2>
        <p />
        <p className="personal-actions" />
      </section>
    </ShellLayout>
  )
}