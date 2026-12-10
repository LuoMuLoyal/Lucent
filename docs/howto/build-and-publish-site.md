---
type: how-to
title: 构建与发布文档站
description: 构建 docs 站（TanStack Start 静态 SPA）并发布到 GitHub Pages。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-04T00:00:00Z'
x-lucent-owner: backend
---

# 构建与发布文档站

文档站（`apps/site`）是一个 TanStack Start 静态 SPA，产物在 `apps/site/dist/client/`，
发布到 GitHub Pages：`https://<owner>.github.io/Lucent/`。

站点内容来自**两个仓库**，但只有 Lucent 推送会触发构建：Luminous 的检出是构建输入，
不是独立触发器。

## 一次发布发生了什么

对应 `.github/workflows/site.yml`：

1. 检出 Lucent 到 `Lucent/`，检出 Luminous 到 `Luminous/`（两者同级，与本地工作区同构）。
   Luminous 走稀疏检出，只取 `docs/`、`plans/`、`lib/features/`、`pubspec.yaml`。
2. `pnpm install`。整个 workspace 都会装：`apps/monolith` 的 postinstall 需要生成
   Prisma client，它只校验 `DATABASE_URL` 是否存在、不连接数据库，所以用一个占位串即可
   （与 `ci.yml` 同一处置）。
3. `pnpm --filter @lucent/site sync:docs`：把两仓的 Markdown 抽进 `content/docs/`。
4. `pnpm --filter @lucent/site verify:docs`：按源树逐篇比对，确认同步没有漏掉任何一页。
5. `pnpm --filter @lucent/site build`：预渲染全部路由 + 导出搜索索引 + 写 `.nojekyll`
   与 `404.html`。
6. 产物形态自检：缺任一必要文件即失败，避免"构建通过但发布出去什么都不显示"。
7. `configure-pages` → `upload-pages-artifact` → `deploy-pages`。

## 为什么 Luminous 检出是必需的

`packages/sync` 的 `createContext` 在找不到同级 Luminous 检出时**直接报错**，而不是
同步一半。否则产物会安静地缺少整个客户端文档区，而构建仍然是绿的——这类失败在发布后
只能靠翻页面才发现。

同一原因，`verify:docs` 用源树实测页数比对，不维护任何"至少 N 篇"的阈值：
阈值会随文档增减而失真，实时比对不会。

## 本地复现

```powershell
# 工作区必须是平铺的：<workspace>/{Lucent,Luminous}
cd Lucent
pnpm --filter @lucent/site sync:docs
pnpm --filter @lucent/site verify:docs
pnpm --filter @lucent/site build
pnpm --filter @lucent/site preview    # 起本地静态服务看产物
```

`pnpm dev`（端口 3300）走 Vite 开发服务器，MDX 热更新，但**不会**跑同步：改了源仓库的
文档要先 `sync:docs` 才能在开发服务器上看到。

## 页面的名字从哪来

同步器取标题的顺序固定是 **`frontmatter.title` → 文档首个 `# H1` → `Untitled`**，把结果写进
生成页面的 `title:`，并剥掉正文里的首个 H1（不剥就会一页两个大标题）。侧栏、面包屑与页面标题
读的都是这个值，所以**改侧栏名字就是改源文档的 `title:`**。

约定：

- 发布面的源文档显式写 `title:`，不让侧栏去猜 H1。没有 title 的时候，侧栏拿到的往往是一句英文
  H1（`Environment Variables`、`Glossary`）或一个裸模块名（`record`）。
- ADR 的 `title:` 以 `ADR-NNNN ` 开头，侧栏才看得出编号，正文标题始终保持全称。
- 归档件与迁移日志不写 title：它们的 H1 就是日期，本来就是合适的名字。

漏写会被门禁拦住：`pnpm docs:verify` 检查 `docs/{explanation,howto,reference}/**`、
`docs/specs/*.md`、`docs/TODO.md`、`plans/*.md` 与 `apps/monolith/src/modules/*/README.md`
（`README.md` 索引页不发布，不在此列）。改的是 `apps/monolith/scripts/docs/coverage.ts` 的
`TITLE_REQUIRED_PATTERNS`。

## 部署前缀

站点挂在 `/Lucent/` 下，这个前缀出现在三处且必须一致，改一处就要改全部：

- `apps/site/vite.config.ts` 的 `base`
- `apps/site/src/lib/sites.ts` 的 `BASE_PATH`
- 由 `BASE_PATH` 拼出的搜索索引地址

应用内部的页面跳转写裸路径（如 `/docs`），前缀由路由与 Vite 注入；再手写一遍会得到
`/Lucent/Lucent/docs` 这种死链。

## 预渲染

文档全部位于 `/docs/$` 这个动态路由下，而 Start 的路由发现**会跳过含 `$` 的路径**。
因此构建前由 `apps/site/scripts/build/prerender.ts` 从内容树生成路由清单，交给
`prerender.pages`；产物是 `<route>/index.html`，搜索引擎能读到渲染后的 HTML。

`crawlLinks` 保持关闭：开着会连 `public/compodoc/` 下几百个静态 HTML 一起爬。

## compodoc

compodoc 由 `pnpm docs:compodoc` 生成，输出目录是 `apps/site/public/compodoc`
（配置在 `apps/monolith/compodoc.json` 的 `output`）。

**直接生成到站点，不再复制一遍。** 早先的形态是生成到
`apps/monolith/docs/reference/generated/compodoc` 再由 `packages/sync` 整体拷贝到
`apps/site/public/compodoc`——同一份 120 MB 的产物在磁盘上存在两次，且每次同步都要
重建。现在只有一个落点。

它是 Vite 的静态根目录，产物原样复制进 `dist/client/compodoc/`，不经过路由预渲染。
`apps/site/public/compodoc/` 已在 `.gitignore` 中忽略；构建前需至少生成一次，否则
站点里没有这份资源。

## 搜索

索引由 `apps/site/scripts/build/search.ts` 在构建后导出到
`dist/client/api/search.json`，浏览器一次性下载后在本地检索。静态托管没有进程处理查询
参数，所以不使用请求式的 `/api/search`。

默认索引不收录 `docs/<collection>/archive/`：那些是历史文档，占正文体积的大部分，
搜索框要找的是仍在维护的页面。引擎是 fumadocs 包着的 ZBSearch。查询用倒排索引，
结果只读标题和 URL，所以导出时关掉排序（否则 `content` 会再存一份），并且不把正文
留在文档库里。归档页仍在站上，只是不进这次下载。

## 故障排查

| 现象                         | 原因                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------- |
| 构建报"找不到 Luminous 检出" | 两个仓库没有检出为同级目录，或 Luminous 缺 `pubspec.yaml`                        |
| 构建报未知代码块语言         | 文档里用了 shiki 未内置的语言标识；`source.config.ts` 的 `fallbackLanguage` 兜底 |
| 发布后页面全白               | 检查 `BASE_PATH` 与 `vite.config.ts` 的 `base` 是否一致                          |
| 文档区缺一整块               | 先在本地跑 `verify:docs`，它按源树比对，能指名缺了哪些页                         |
