/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'

import { resolveDocHref, type DocHrefPage, type DocHrefSource } from './docHref'

/**
 * The pages sync actually publishes, keyed by the filename fumadocs indexes.
 * `README.md` is not in here: it was written out as `index.md`.
 */
const pages: Record<string, string> = {
  'lucent/index.md': '/docs/lucent',
  'lucent/todo.md': '/docs/lucent/todo',
  'lucent/explanation/architecture.md': '/docs/lucent/explanation/architecture',
  'lucent/explanation/contract-generation-and-errors.md':
    '/docs/lucent/explanation/contract-generation-and-errors',
  'lucent/reference/deployment.md': '/docs/lucent/reference/deployment',
  'lucent/reference/adr/index.md': '/docs/lucent/reference/adr',
  'lucent/reference/adr/0003-api-envelope-contract.md':
    '/docs/lucent/reference/adr/0003-api-envelope-contract',
  'lucent/specs/goal-and-requirements.md': '/docs/lucent/specs/goal-and-requirements',
}

function source(): DocHrefSource {
  return {
    resolveHref(href, page) {
      if (!href.startsWith('./') && !href.startsWith('../')) return href
      const dir = page.path.split('/').slice(0, -1).join('/')
      const out: string[] = []
      for (const segment of `${dir}/${href}`.split('/')) {
        if (segment === '..') out.pop()
        else if (segment !== '' && segment !== '.') out.push(segment)
      }
      return pages[out.join('/')] ?? href
    },
  }
}

const architecture: DocHrefPage = { path: 'lucent/explanation/architecture.md' }
const index: DocHrefPage = { path: 'lucent/index.md' }
const adr: DocHrefPage = { path: 'lucent/reference/adr/0003-api-envelope-contract.md' }

describe('resolveDocHref', () => {
  test('a same-directory link becomes that page’s route', () => {
    expect(resolveDocHref(source(), architecture, 'contract-generation-and-errors.md')).toBe(
      '/docs/lucent/explanation/contract-generation-and-errors',
    )
  })

  test('a ../ link keeps the section the route template would drop', () => {
    expect(
      resolveDocHref(source(), architecture, '../reference/adr/0003-api-envelope-contract.md'),
    ).toBe('/docs/lucent/reference/adr/0003-api-envelope-contract')
  })

  test('an index page’s bare relative links leave the index', () => {
    expect(resolveDocHref(source(), index, 'specs/goal-and-requirements.md')).toBe(
      '/docs/lucent/specs/goal-and-requirements',
    )
  })

  test('README.md resolves to the directory route sync published as index.md', () => {
    expect(resolveDocHref(source(), index, 'reference/adr/README.md')).toBe(
      '/docs/lucent/reference/adr',
    )
  })

  test('a capitalised filename matches the lowercased published file', () => {
    expect(resolveDocHref(source(), index, 'TODO.md')).toBe('/docs/lucent/todo')
  })

  test('a hash survives the rewrite', () => {
    expect(
      resolveDocHref(source(), architecture, '../reference/deployment.md#three-hosts'),
    ).toBe('/docs/lucent/reference/deployment#three-hosts')
  })

  test('a same-directory ADR link resolves, and a missing page stays absolute', () => {
    expect(resolveDocHref(source(), adr, '0003-api-envelope-contract.md')).toBe(
      '/docs/lucent/reference/adr/0003-api-envelope-contract',
    )
    expect(resolveDocHref(source(), index, 'specs/missing.md')).toBe('/docs/lucent/specs/missing')
  })

  test('an already-routed /docs link only loses the markdown suffix', () => {
    expect(
      resolveDocHref(
        source(),
        index,
        '/docs/lucent/reference/adr/0003-api-envelope-contract.md',
      ),
    ).toBe('/docs/lucent/reference/adr/0003-api-envelope-contract')
  })

  test('a bundle-rooted /reference link stays inside the current section', () => {
    expect(resolveDocHref(source(), architecture, '/reference/adr/README.md')).toBe(
      '/docs/lucent/reference/adr',
    )
  })

  test('external addresses and in-page anchors are left alone', () => {
    expect(resolveDocHref(source(), index, 'https://example.com/a.md')).toBe(
      'https://example.com/a.md',
    )
    expect(resolveDocHref(source(), index, '#specs')).toBe('#specs')
    expect(resolveDocHref(source(), index, '/docs/lucent/specs')).toBe('/docs/lucent/specs')
  })
})
