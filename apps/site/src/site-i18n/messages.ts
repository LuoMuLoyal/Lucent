/**
 * Site chrome strings. Synced documents and the LightRAG UI are not in here.
 *
 * Both catalogs must carry the same keys. `messages.test.ts` fails the build
 * of that contract when one side grows a string the other does not have.
 */
export const en = {
  /**
   * Page titles. The product name stays `Luminous` in both catalogs — it is a
   * name, not a translated phrase — and the suffix is the one-line positioning.
   */
  title: {
    home: 'Luminous — a composable agent of sparse records and a knowledge hypergraph',
    blog: 'Blog — Luminous',
    extensions: 'Extensions — Luminous',
  },
  nav: {
    graph: 'Graph',
    api: 'API',
    architecture: 'Architecture',
  },
  home: {
    docs: 'Documentation',
    download: 'Download',
  },
  graph: {
    loading: 'Loading graph…',
  },
  locale: {
    label: 'Language',
    en: 'English',
    zh: '中文',
  },
}

export const zh: typeof en = {
  title: {
    home: 'Luminous — 稀疏记录与知识超图谱结合的组合式智能体',
    blog: '博客 — Luminous',
    extensions: '扩展 — Luminous',
  },
  nav: {
    graph: '图谱',
    api: 'API',
    architecture: '架构',
  },
  home: {
    docs: '文档',
    download: '下载',
  },
  graph: {
    loading: '正在加载图谱…',
  },
  locale: {
    label: '语言',
    en: 'English',
    zh: '中文',
  },
}

export type SiteMessages = typeof en
