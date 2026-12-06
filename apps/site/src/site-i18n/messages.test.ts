/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'

import { siteI18n } from './instance'
import { en, zh } from './messages'

function leafKeys(value: unknown, prefix = ''): string[] {
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) =>
      leafKeys(child, prefix ? `${prefix}.${key}` : key),
    )
  }
  return [prefix]
}

describe('site messages', () => {
  test('English and Chinese catalogs have the same keys', () => {
    expect(leafKeys(zh)).toEqual(leafKeys(en))
  })
})

describe('site language resolution', () => {
  test('a regional or traditional Chinese tag uses the one Chinese catalog', async () => {
    await siteI18n.changeLanguage('zh-CN')
    expect(siteI18n.resolvedLanguage).toBe('zh')
    await siteI18n.changeLanguage('zh-Hant')
    expect(siteI18n.resolvedLanguage).toBe('zh')
  })

  test('an unsupported language falls back to English', async () => {
    await siteI18n.changeLanguage('fr-FR')
    expect(siteI18n.resolvedLanguage).toBe('en')
    await siteI18n.changeLanguage('ja')
    expect(siteI18n.resolvedLanguage).toBe('en')
  })
})
