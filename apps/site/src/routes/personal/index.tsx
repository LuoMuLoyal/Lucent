import { createFileRoute } from '@tanstack/react-router'
import { Trans, useTranslation } from 'react-i18next'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { site, socialPreviewImage } from '@/lib/sites'
import { pageTitle, siteText, usePageTitle } from '@/site-i18n/pageTitle'

const title = pageTitle('title.about')
const description = siteText('personal.description')

/** Short identity labels — rendered as pills in the identity section. */
const IDENTITY_TAGS = [
  'personal.tagIndie',
  'personal.tagFullstack',
  'personal.tagMartian',
  'personal.tagWanderer',
  'personal.tagRealist',
] as const

/** Bio chips under the tags — same pill chrome, denser wrap. */
const IDENTITY_BIO_CHIPS = [
  'personal.bioFlight',
  'personal.bioHebei',
  'personal.bioMixed',
  'personal.bioPin',
  'personal.bioSchool',
  'personal.bioBoarder',
  'personal.bioRide',
  'personal.bioOffer',
  'personal.bioChinese',
  'personal.bioPdd',
  'personal.bioMxbc',
  'personal.bioAward',
  'personal.bioId',
  'personal.bioCet',
  'personal.bioIelts',
  'personal.bioEngel',
  'personal.bioNobel',
  'personal.bioSurf',
  'personal.bioLang',
  'personal.bioBank',
] as const

/** Framework / stack names — proper nouns, not translated. */
const LUMINOUS_STACK = [
  'Flutter',
  'Dart',
  'KMP',
  'Kotlin',
  'Riverpod',
  'flutter_hooks',
  'Forui',
  'Drift',
  'SQLite3MC',
  'go_router',
  'Dio',
  'fpdart',
  'freezed',
  'fl_chart',
  'Compose Wear OS',
] as const

const LUCENT_STACK = [
  'TypeScript',
  'NestJS',
  'Fastify',
  'Prisma',
  'PostgreSQL',
  'BullMQ',
  'Redis',
  'LangGraph',
  'Zod',
  'Python',
  'FastAPI',
  'Neo4j',
  'TanStack Start',
  'React',
  'Vite',
  'Tauri',
  'Go',
  'pnpm',
  'Turborepo',
] as const

/** Personal stack inventory — joined with a separator, not pills. */
const STACK_SEP = ' · '

const STACK_LANGUAGES = [
  'JavaScript',
  'TypeScript',
  'Python',
  'Java',
  'C',
  'Dart',
  'Go',
  'Kotlin',
  'SQL',
  'HTML',
  'CSS',
  'Shell',
] as const

const STACK_FRAMEWORKS = [
  'Flutter',
  'uni-app',
  'Node.js',
  'Express',
  'Koa',
  'NestJS',
  'Fastify',
  'Vue',
  'React',
  'Nuxt',
  'Next.js',
  'TanStack Start',
  'Vite',
  'Tailwind',
  'shadcn',
  'Tauri',
  'Riverpod',
  'Forui',
  'Drift',
  'Compose Wear OS',
  'FastAPI',
  'LangGraph',
  'Prisma',
  'Zod',
] as const

const STACK_DATA = [
  'PostgreSQL',
  'Redis',
  'Neo4j',
  'RabbitMQ',
  'BullMQ',
  'RustFS',
  'SQLite3MC',
  'LightRAG',
  'Semantica',
  'mem0',
  'rnacos',
] as const

const STACK_OPS = [
  'Docker',
  'Docker Compose',
  'pnpm',
  'Turborepo',
  'Git',
  'OTel Collector',
  'VictoriaMetrics',
  'VictoriaLogs',
  'VictoriaTraces',
  'Grafana',
  'Jaeger',
  'node-exporter',
] as const

const CONTACT_EMAILS = [
  'luomuloyal@qq.com',
  'luomuloyal@outlook.com',
  'luomuloyal@gmail.com',
] as const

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
 * Opens with README.md like Landing — name, short tags, lede, CTAs. Identity
 * below keeps only the bio chips; then focus → stack → contact → path.
 */
function PersonalPage() {
  usePageTitle('title.about')
  const { t } = useTranslation('site')

  const fileReadme = t('personal.fileReadme')
  const fileIdentity = t('personal.fileIdentity')
  const fileFocus = t('personal.fileFocus')
  const fileStack = t('personal.fileStack')
  const fileContact = t('personal.fileContact')
  const filePath = t('personal.filePath')

  const files = [
    { href: '#readme', label: fileReadme },
    { href: '#identity', label: fileIdentity },
    { href: '#focus', label: fileFocus },
    { href: '#stack', label: fileStack },
    { href: '#contact', label: fileContact },
    { href: '#path', label: filePath },
  ]

  return (
    <ShellLayout workspace="whoami" nav="about" files={files}>
      <section className="file-section personal-section hero" id="readme" data-file={fileReadme}>
        <p className="file-comment">{`<!-- ${fileReadme} -->`}</p>
        <p className="hero-kicker">
          <span className="pill pill-accent">LuoMuLoyal</span>
        </p>
        <h1 className="hero-title">LuoMuLoyal</h1>
        <div className="identity-tags">
          {IDENTITY_TAGS.map((key, index) => (
            <span key={key} className={index === 0 ? 'pill pill-accent' : 'pill'}>
              {t(key)}
            </span>
          ))}
        </div>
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

      <section className="file-section personal-section" id="identity" data-file={fileIdentity}>
        <p className="file-comment">{`<!-- ${fileIdentity} -->`}</p>
        <h2>{t('personal.identityTitle')}</h2>
        <p className="identity-bio-line">{t('personal.bioBiz')}</p>
        <div className="identity-tags identity-bio-chips">
          {IDENTITY_BIO_CHIPS.map((key) => (
            <span key={key} className="pill">
              {t(key)}
            </span>
          ))}
        </div>
        <p className="identity-bio-line">{t('personal.bioVirtue')}</p>
        <p className="identity-motto">{t('personal.bioMotto')}</p>
      </section>

      <section className="file-section personal-section" id="focus" data-file={fileFocus}>
        <p className="file-comment">{`<!-- ${fileFocus} -->`}</p>
        <h2>{t('personal.focusTitle')}</h2>
        <div className="beats">
          <div className="beat">
            <h3>
              <a href={site.github} target="_blank" rel="noopener noreferrer">
                Luminous
              </a>
            </h3>
            <div className="identity-tags identity-bio-chips">
              {LUMINOUS_STACK.map((name) => (
                <span key={name} className="pill">
                  {name}
                </span>
              ))}
            </div>
          </div>
          <div className="beat">
            <h3>
              <a href={site.lucent} target="_blank" rel="noopener noreferrer">
                Lucent
              </a>
            </h3>
            <div className="identity-tags identity-bio-chips">
              {LUCENT_STACK.map((name) => (
                <span key={name} className="pill">
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="file-section personal-section" id="stack" data-file={fileStack}>
        <p className="file-comment">{`<!-- ${fileStack} -->`}</p>
        <h2>{t('personal.stackTitle')}</h2>
        <div className="beats">
          <div className="beat">
            <h3>{t('personal.stackLang')}</h3>
            <p className="stack-line">{STACK_LANGUAGES.join(STACK_SEP)}</p>
          </div>
          <div className="beat">
            <h3>{t('personal.stackFramework')}</h3>
            <p className="stack-line">{STACK_FRAMEWORKS.join(STACK_SEP)}</p>
          </div>
          <div className="beat">
            <h3>{t('personal.stackData')}</h3>
            <p className="stack-line">{STACK_DATA.join(STACK_SEP)}</p>
          </div>
          <div className="beat">
            <h3>{t('personal.stackOps')}</h3>
            <p className="stack-line">{STACK_OPS.join(STACK_SEP)}</p>
          </div>
        </div>
      </section>

      <section className="file-section personal-section" id="contact" data-file={fileContact}>
        <p className="file-comment">{`<!-- ${fileContact} -->`}</p>
        <h2>{t('personal.contactTitle')}</h2>
        <div className="hero-ctas">
          {CONTACT_EMAILS.map((email) => (
            <a key={email} className="btn" href={`mailto:${email}`}>
              <svg className="i" aria-hidden="true">
                <use href="#i-mail" />
              </svg>
              {email}
            </a>
          ))}
          <a
            className="btn"
            href={site.githubProfile}
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg className="i i-fill" aria-hidden="true">
              <use href="#i-github" />
            </svg>
            LuoMuLoyal
          </a>
        </div>
      </section>

      <section className="file-section personal-section" id="path" data-file={filePath}>
        <p className="file-comment">{`<!-- ${filePath} -->`}</p>
        <h2>{t('personal.pathTitle')}</h2>
        <p />
      </section>
    </ShellLayout>
  )
}
