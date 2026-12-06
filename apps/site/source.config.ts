import { defineConfig } from 'fumadocs-mdx/config'

import { remarkRewriteDocLinks } from './scripts/rewrite-doc-links.ts'

/**
 * Global MDX compilation options for the documentation site.
 *
 * ## Why `fallbackLanguage`
 *
 * Code blocks are highlighted by shiki, which only knows the languages bundled
 * with it. The documentation is written across two repositories and includes
 * identifiers it does not ship — `datalog`, and whatever gets written next —
 * and an unknown language makes the **whole build** fail:
 *
 *     ShikiError: Language `datalog` not found, you may need to load it first
 *
 * The blast radius is entirely out of proportion to the benefit: one label in
 * one document stops every page from being built. A whitelist does not help
 * either, since it has to be maintained against documents that are written in
 * other repositories.
 *
 * `fallbackLanguage: 'plaintext'` renders such a block as plain text. The
 * content still shows; it just is not coloured.
 *
 * ## Why `themes` is spelled out
 *
 * `rehypeCodeOptions` requires either `theme` or `themes`. fumadocs injects
 * its defaults only when neither is given, so once this object exists the
 * defaults must be restated. These two are those defaults — github-light and
 * github-dark with `defaultColor: false` — kept explicit so the appearance does
 * not change when the fallback is added.
 */
export default defineConfig({
  mdxOptions: {
    // Source links name the `.md` file. Routes do not. This pass rewrites a
    // link only when that file is a page under `content/docs`.
    remarkPlugins: [remarkRewriteDocLinks],
    rehypeCodeOptions: {
      fallbackLanguage: 'plaintext',
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      defaultColor: false,
    },
  },
})
