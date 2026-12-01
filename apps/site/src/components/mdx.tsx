import defaultMdxComponents from 'fumadocs-ui/mdx'
import type { MDXComponents } from 'mdx/types'

/**
 * MDX component map.
 *
 * Custom components used inside documentation pages (error-code tables and the
 * like) are mounted here. Synced documents use plain Markdown only, so today
 * this just forwards the fumadocs defaults.
 */
export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    ...components,
  }
}

export const useMDXComponents = getMDXComponents

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>
}
