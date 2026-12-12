import { createFileRoute } from '@tanstack/react-router'
import { Trans, useTranslation } from 'react-i18next'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { site, socialPreviewImage } from '@/lib/sites'
import { pageTitle, siteText, usePageTitle } from '@/site-i18n/pageTitle'

const title = pageTitle('title.about')
const description = siteText('personal.description')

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
 * The personal project's About page.
 *
 * Hero markup matches Landing: kicker → title → tagline → lede → CTAs. No
 * download block — this page is the person, not the installer. Sections below
 * are identity → focus → stack → contact → path; album is a sibling route.
 */
function PersonalPage() {
  usePageTitle('title.about')
  const { t } = useTranslation('site')

  const fileIdentity = t('personal.fileIdentity')
  const fileFocus = t('personal.fileFocus')
  const fileStack = t('personal.fileStack')
  const fileContact = t('personal.fileContact')
  const filePath = t('personal.filePath')

  const files = [
    { href: '#identity', label: fileIdentity },
    { href: '#focus', label: fileFocus },
    { href: '#stack', label: fileStack },
    { href: '#contact', label: fileContact },
    { href: '#path', label: filePath },
  ]

  return (
    <ShellLayout workspace="whoami" nav="about" files={files}>
      <section
        className="file-section personal-section hero"
        id="identity"
        data-file={fileIdentity}
      >
        <p className="file-comment">{`<!-- ${fileIdentity} -->`}</p>
        <p className="hero-kicker">
          <span className="pill pill-accent">LuoMuLoyal</span>
        </p>
        <h1 className="hero-title">LuoMuLoyal</h1>
        <p className="hero-tagline">{t('personal.tagline')}</p>
        <p className="hero-lede">
          <Trans i18nKey="personal.lede" ns="site" components={{ strong: <strong /> }} />
        </p>
        <div className="hero-ctas">
          <a className="btn" href={site.github} target="_blank" rel="noopener noreferrer">
            <svg className="i i-fill" aria-hidden="true">
              <use href="#i-github" />
            </svg>
            {t('home.viewGithub')}
            <span className="gh-stars" hidden title="GitHub stars">
              <svg className="i" aria-hidden="true">
                <use href="#i-star" />
              </svg>
              <span data-gh-stars-count></span>
              <span className="visually-hidden"> stars</span>
            </span>
          </a>
          <a className="btn" href={`mailto:${site.email}`}>
            <svg className="i" aria-hidden="true">
              <use href="#i-mail" />
            </svg>
            {t('home.email')}
          </a>
        </div>
      </section>

      <section className="file-section personal-section" id="focus" data-file={fileFocus}>
        <p className="file-comment">{`<!-- ${fileFocus} -->`}</p>
        <h2>{t('personal.focusTitle')}</h2>
        <p />
      </section>

      <section className="file-section personal-section" id="stack" data-file={fileStack}>
        <p className="file-comment">{`<!-- ${fileStack} -->`}</p>
        <h2>{t('personal.stackTitle')}</h2>
        <p />
      </section>

      <section className="file-section personal-section" id="contact" data-file={fileContact}>
        <p className="file-comment">{`<!-- ${fileContact} -->`}</p>
        <h2>{t('personal.contactTitle')}</h2>
        <p />
        <p className="personal-actions" />
      </section>

      <section className="file-section personal-section" id="path" data-file={filePath}>
        <p className="file-comment">{`<!-- ${filePath} -->`}</p>
        <h2>{t('personal.pathTitle')}</h2>
        <p />
      </section>
    </ShellLayout>
  )
}
