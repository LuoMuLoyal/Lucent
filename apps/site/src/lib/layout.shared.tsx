import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

import { site } from '@/lib/sites'

/**
 * Options shared by every Fumadocs layout (docs / home).
 *
 * `nav.url` is `/`, which leaves the docs area and returns to the landing page.
 */
export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: site.product,
      url: '/',
    },
    githubUrl: site.github,
    links: [
      {
        type: 'main',
        on: 'menu',
        text: '文档图谱',
        url: '/graph',
      },
    ],
  }
}
