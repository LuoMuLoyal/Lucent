/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'

import { titleFromFile } from './docTitle'

describe('titleFromFile', () => {
  test('uses the filename without its extension', () => {
    expect(titleFromFile('D:/docs/DOCS.md')).toBe('DOCS')
    expect(titleFromFile('content/docs/getting-started.mdx')).toBe('getting-started')
  })

  test('uses the directory name for index files', () => {
    expect(titleFromFile('content/docs/build-an-extension/index.md')).toBe('build-an-extension')
  })
})
