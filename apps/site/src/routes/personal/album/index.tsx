import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { site, socialPreviewImage, withBase } from '@/lib/sites'
import { pageTitle, siteText, usePageTitle } from '@/site-i18n/pageTitle'

const title = pageTitle('title.album')
const description = siteText('personal.description')

export const Route = createFileRoute('/personal/album/')({
  head: () => ({
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: `${site.origin}/personal/album/` },
      { property: 'og:image', content: socialPreviewImage },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'canonical', href: `${site.origin}/personal/album/` }],
  }),
  component: AlbumPage,
})

/**
 * Personal album — a sibling of About under the Personal project rail.
 *
 * Skeleton only: the photo grid lands later (see the album plan). Same shell
 * frame as the other project pages so switching left-rail entries stays an
 * ordinary navigation.
 */
function AlbumPage() {
  usePageTitle('title.album')
  const { t } = useTranslation('site')
  const albumFile = t('personal.albumFile')

  const files = [{ href: withBase('/personal/album/'), label: albumFile }]

  return (
    <ShellLayout workspace="album" nav="album" files={files}>
      <section className="file-section personal-section hero" id="readme" data-file={albumFile}>
        <p className="file-comment">{`<!-- ${albumFile} -->`}</p>
        <h1 className="hero-title">{t('personal.albumHeading')}</h1>
        <p className="hero-lede" />
      </section>
    </ShellLayout>
  )
}
