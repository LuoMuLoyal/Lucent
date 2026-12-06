/**
 * Site chrome strings. Synced documents and the LightRAG UI are not in here.
 *
 * Both catalogs must carry the same keys. `messages.test.ts` fails the build
 * of that contract when one side grows a string the other does not have.
 */
export const en = {
  nav: {
    graph: 'Graph',
    api: 'API',
    architecture: 'Architecture',
  },
  home: {
    docs: 'Documentation',
    download: 'Download',
  },
  locale: {
    label: 'Language',
    en: 'English',
    zh: '中文',
  },
}

export const zh: typeof en = {
  nav: {
    graph: '图谱',
    api: 'API',
    architecture: '架构',
  },
  home: {
    docs: '文档',
    download: '下载',
  },
  locale: {
    label: '语言',
    en: 'English',
    zh: '中文',
  },
}

export type SiteMessages = typeof en
