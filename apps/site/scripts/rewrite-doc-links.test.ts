import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { rewriteDocHref, remarkRewriteDocLinks } from './rewrite-doc-links.ts'

function fixture(): { root: string; page: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'doc-links-'))
  const docs = path.join(root, 'content', 'docs')
  mkdirSync(path.join(docs, 'lucent', 'explanation'), { recursive: true })
  mkdirSync(path.join(docs, 'lucent', 'reference', 'adr'), { recursive: true })
  writeFileSync(path.join(docs, 'lucent', 'explanation', 'architecture.md'), '# Architecture\n')
  writeFileSync(path.join(docs, 'lucent', 'explanation', 'contract-generation-and-errors.md'), '# Contract\n')
  writeFileSync(path.join(docs, 'lucent', 'reference', 'adr', '0003-api-envelope-contract.md'), '# ADR\n')
  writeFileSync(path.join(docs, 'lucent', 'todo.md'), '# TODO\n')
  writeFileSync(path.join(docs, 'lucent', 'index.mdx'), '# Lucent\n')
  writeFileSync(path.join(docs, 'index.mdx'), '# Docs\n')
  return { root: docs, page: path.join(docs, 'lucent', 'explanation', 'architecture.md') }
}

test('parent-relative .md links become extensionless routes', () => {
  const { root, page } = fixture()
  const href = rewriteDocHref('../reference/adr/0003-api-envelope-contract.md', page, root)
  assert.equal(href, '/docs/lucent/reference/adr/0003-api-envelope-contract')
})

test('same-directory links without a dot prefix are rewritten', () => {
  const { root, page } = fixture()
  assert.equal(
    rewriteDocHref('contract-generation-and-errors.md', page, root),
    '/docs/lucent/explanation/contract-generation-and-errors',
  )
})

test('query and fragment survive the rewrite', () => {
  const { root } = fixture()
  assert.equal(
    rewriteDocHref('../todo.md?plain=1#later', path.join(root, 'lucent', 'reference', 'deployment.md'), root),
    '/docs/lucent/todo?plain=1#later',
  )
})

test('source casing is folded onto the published filename', () => {
  const { root } = fixture()
  const from = path.join(root, 'lucent', 'reference', 'deployment.md')
  mkdirSync(path.dirname(from), { recursive: true })
  writeFileSync(from, '# Deployment\n')
  assert.equal(rewriteDocHref('../TODO.md', from, root), '/docs/lucent/todo')
})

test('index pages drop the index segment', () => {
  const { root, page } = fixture()
  assert.equal(rewriteDocHref('../index.mdx', page, root), '/docs/lucent')
  assert.equal(rewriteDocHref('../../index.mdx', page, root), '/docs')
})

test('a README link uses the section index when that is the published page', () => {
  const { root, page } = fixture()
  assert.equal(rewriteDocHref('../README.md', page, root), '/docs/lucent')
})

test('links that are not pages stay unchanged', () => {
  const { root, page } = fixture()
  assert.equal(rewriteDocHref('../../../../AGENTS.md', page, root), '../../../../AGENTS.md')
  assert.equal(rewriteDocHref('https://example.com/a.md', page, root), 'https://example.com/a.md')
  assert.equal(rewriteDocHref('#section', page, root), '#section')
  assert.equal(rewriteDocHref('missing.md', page, root), 'missing.md')
  assert.equal(rewriteDocHref('/other/file.md', page, root), '/other/file.md')
})

test('an absolute /docs link that still carries .md is rewritten when the file exists', () => {
  const { root, page } = fixture()
  assert.equal(
    rewriteDocHref('/docs/lucent/reference/adr/0003-api-envelope-contract.md', page, root),
    '/docs/lucent/reference/adr/0003-api-envelope-contract',
  )
})

test('the remark plugin rewrites link and definition urls in one tree', () => {
  const { root, page } = fixture()
  const tree = {
    type: 'root',
    children: [
      {
        type: 'link',
        url: '../reference/adr/0003-api-envelope-contract.md',
        children: [{ type: 'text', value: 'ADR-0003' }],
      },
      { type: 'definition', url: 'contract-generation-and-errors.md#generate', identifier: 'contract' },
      { type: 'link', url: 'https://example.com/readme.md', children: [] },
    ],
  }
  remarkRewriteDocLinks()(tree, { path: page, cwd: root })
  assert.equal(tree.children[0].url, '/docs/lucent/reference/adr/0003-api-envelope-contract')
  assert.equal(tree.children[1].url, '/docs/lucent/explanation/contract-generation-and-errors#generate')
  assert.equal(tree.children[2].url, 'https://example.com/readme.md')
})
