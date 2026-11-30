# 将文档站与 Lumine 并入 Lucent monorepo（Luminary 退役）

> 状态：草案，待评审后执行。执行完毕按约定删除本文件，决策沉淀到 ADR + 迁移日志。
> 作者：lead · 创建：2026-11-27 · 相关仓库：`Lucent`（宿主）、`Luminary`（被吸收，随后删除）、`Luminous`（保持独立）

---

## 一、目标与结论

把 `Luminary` 里的 **文档站（apps/site）** 与 **Lumine（apps/lumine）** 及其构建期依赖
**packages/sync** 迁入 `Lucent` 这个**已经存在**的 pnpm + Turborepo monorepo；
`apps/personal` **直接删除**；`Luminary` 仓库随之**整体退役**。
此后官网与文档站改用 **Lucent 仓库的 GitHub Pages** 托管（替代现行七牛 Kodo + CDN）。

**结论先行**：技术可行。底座高度吻合——两仓 Node 均为 `26.13.0`、pnpm 均为 `12.0.0`、
都用 Turborepo、`apps/* + packages/*` 布局同构、包名无冲突（`@luminary/*` vs
`monolith/ontology/admin/contracts`）。真正的风险不在"能不能编译"，而在**几个静默失效点**
——它们不报错，只表现为"同步成功但内容为空 / 构建偶发缺内容 / 产物被误提交"。
第二节把每一处都点名，执行时必须逐条打勾。

---

## 二、必须攻克的静默失效点（本计划的核心）

| #       | 位置                                                | 现状                                                                                                                                                                                                                                                                           | 迁入后为什么会坏                                                                                                                                                                                                                                          | 必须怎么改                                                                                                                                                                                                  |
| ------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1**  | `packages/sync/src/context.ts`                      | `repoRoot=findUp(pnpm-workspace.yaml)`；`workspaceRoot=repoRoot/..`；`lucentRoot=join(workspaceRoot,"Lucent")`；`luminousRoot=join(workspaceRoot,"Luminous")`                                                                                                                  | 搬进 Lucent 后 `lucentRoot` 会**恰好**等于 `repoRoot`（因为仓库就叫 Lucent，父目录下还有同名目录，两处都能命中）。属于**巧合通过**；一旦换克隆目录名或单独 clone 就静默指向错误/不存在的目录，`sync:docs` 报"成功但内容为空"                              | 显式区分：`lucentRoot = repoRoot`；`luminousRoot = join(workspaceRoot,"Luminous")`（`Luminous` 仍是同级独立仓）。同步更新 `run.ts` 里 `existsSync(luminousRoot) && existsSync(lucentRoot)` 的预检与报错文案 |
| **T2**  | `apps/lumine/scripts/contract/generate.ts`          | 同上：`workspaceRoot = repoRoot/..`，再 `join(workspaceRoot,"Lucent","docs",...,"openapi.json")`                                                                                                                                                                               | 同上，巧合通过 + 换环境即静默失败（好在它缺契约时会**显式抛错**，比 sync 略安全）                                                                                                                                                                         | `openapiPath = join(repoRoot,"docs","reference","generated","openapi.json")`                                                                                                                                |
| **T3**  | `packages/sync/src/verify-docs.ts`                  | 独立重复一份 `findUp(pnpm-workspace.yaml)` → `workspaceRoot/..` → `LUMINOUS`/`LUCENT`                                                                                                                                                                                          | 与 T1 同源，且是**门禁**：它指错就等于门禁在数空气                                                                                                                                                                                                        | 与 T1 收敛到同一套解析（建议直接复用 `context.ts`，消灭这份重复）                                                                                                                                           |
| **T4**  | `turbo.json`（Lucent） vs `turbo.jsonc`（Luminary） | 两套独立配置                                                                                                                                                                                                                                                                   | 合并时丢掉 Luminary 头部写死的 3 条约束→**偶发**空内容/构建失败：①`sync:docs` 必须 `cache:false`；②`sync:docs` 只能由 `apps/site` 一处声明（曾两处声明被 Turbo 并发 rmdir 报 EPERM）；③`ci:docs` 必须显式 `dependsOn:["sync:docs","verify:docs","build"]` | 把 Luminary 的 `sync:docs/verify:docs/ci:docs` 任务与这 3 条约束原样并入 Lucent `turbo.json` 的 `tasks`；保留 Lucent 现有的 `futureFlags`/`globalEnv`/Go/Py 任务                                            |
| **T5**  | `.gitignore`                                        | Luminary 根 `.gitignore` 有 Lucent 没有的规则：`apps/site/content/docs/{luminous,lucent}/`、`content/docs/meta.json`、`content/docs/{index.mdx,api,errors,compodoc}`、`public/compodoc/`、`dist/`、`out/`、`.source/`、`.out-snapshot/`、`apps/lumine/src-tauri/{target,gen}/` | 不移植则一次 `git add -A` 把同步副本 + Start/Tauri 构建产物全提交（Lucent 自身注释就记录过"前导 `/` 锚定导致 2.3k 构建文件被误提交"的同型事故）                                                                                                           | 合并为单一根 `.gitignore`；**注意前导 `/` 只锚定根目录**，子应用产物用无前导 `/` 的目录名匹配（照抄 Luminary 的写法）。`packages/sync` 的 `assertCopiesIgnored()` 会自检副本是否被忽略，留着它              |
| **T6**  | `pnpm-workspace.yaml` 的 `allowBuilds`              | Lucent 与 Luminary 各有一份                                                                                                                                                                                                                                                    | 漏 `simple-git-hooks:true` → **postinstall 静默不装 git hook**；漏 `sharp:false/@sentry/cli:false` → 安装期行为漂移                                                                                                                                       | 合并去重：Lucent 现有 + Luminary 的 `@sentry/cli:false`、`sharp:false`、`simple-git-hooks:true`                                                                                                             |
| **T7**  | git hook 策略                                       | Lucent：commitlint（`prepare: simple-git-hooks`）；Luminary：`lint-staged` + pre-push `pnpm check`                                                                                                                                                                             | 合并后共用一个 `.git`，两套 hook 不能并存                                                                                                                                                                                                                 | **取两家之长**（见 §六）：pre-commit = lint-staged（格式化/暂存面）；commit-msg = commitlint（提交信息）；pre-push = 仅 `lint:check`+文档门禁（保持 Lucent 现状，重活下沉 CI）                              |
| **T8**  | `.github/workflows/*`                               | Luminary 有 `site.yml`（**checkout 三仓平铺**、七牛部署）、`lumine.yml`；与 Lucent 的 `codeql`/`osv-scanner`/`scorecard` 重叠                                                                                                                                                  | `--filter @luminary/site`、`working-directory: Luminary`、三仓 checkout 全部失效；部署目标从七牛改 GitHub Pages                                                                                                                                           | 见 §七。删三仓 checkout（同仓即可）、filter 改新包名、`site.yml` 的 build 门禁保留、部署 job 换成 GitHub Pages 发布                                                                                         |
| **T9**  | 硬编码 `Lucent/`、`Luminous/` 路径字面量            | `apps/site/source.config.ts` 等注释/代码里散落 `Lucent/docs/...`、`Luminous/...` 路径                                                                                                                                                                                          | 部分可能是字符串实参而非注释，搬迁后指错                                                                                                                                                                                                                  | 全量 grep `Lucent/`、`Luminous/` 字面量，区分"注释"与"实际路径实参"，后者改为经 `ctx`/`repoRoot` 推导                                                                                                       |
| **T10** | 根 `AGENTS.md` / `CLAUDE.md`                        | 明确写"三个仓库必须平铺，少一个 `sync:docs` 报成功但内容为空 / `pnpm contract` 直接抛错"                                                                                                                                                                                       | 搬迁后该叙述全部过时，会误导后续 agent                                                                                                                                                                                                                    | 改写为"Lucent monorepo（含 site/lumine/sync）+ 同级独立 Luminous"；同步 `docs/deployment.md`、`security-and-ci.md`、各 app README                                                                           |

---

## 三、目标布局

```
Lucent/                              # 唯一 monorepo 根，也是唯一 git 仓库
├── apps/
│   ├── monolith/                    # [既有] NestJS 后端
│   ├── ontology/                    # [既有] semantica-service (Py)
│   ├── site/                        # [新] 官网 + 文档站 (TanStack Start 静态 SPA)
│   └── lumine/                      # [新] Lumine 药品知识工作台 (Tauri2 + TanStack)
│       └── src-tauri/               #        Rust 外壳
├── packages/
│   ├── contracts/                   # [既有] Go 绑定
│   └── sync/                        # [新] 两仓文档同步 + 构建门禁（site 的库依赖）
├── admin/                           # [既有] shadcn-admin SPA
├── scripts/deploy/                  # [新] 由 Luminary/scripts/deploy 迁入（或退役，见 §七）
├── docs/  plans/                    # [既有] 文档与计划
├── pnpm-workspace.yaml              # 合并 allowBuilds
├── turbo.json                       # 合并 site/lumine 的任务与约束
└── .gitignore / .npmrc / .node-version / package.json（packageManager 不变）
```

`apps/personal`：**删除**，不入库。其占用的 `devluo.com/` 根路径因此释放（见 §七 域名）。

---

## 四、包名与命名空间

建议统一到 `@lucent/*`，与宿主仓库命名空间一致，也让 `--filter` 一目了然：

| 旧                 | 新               |
| ------------------ | ---------------- |
| `@luminary/site`   | `@lucent/site`   |
| `@luminary/lumine` | `@lucent/lumine` |
| `@luminary/sync`   | `@lucent/sync`   |

落地动作：改三个 `package.json` 的 `name`、所有 `--filter @luminary/*`（根 scripts + CI + 各 app scripts）、
`apps/site/package.json` 对 `@lucent/sync` 的依赖声明、以及其他 `import ... from "@luminary/..."`（若有）。
`turbo` 的 `dependsOn` 走 `^build` 拓扑，不依赖名字，无需改。

> 备选：保留 `@luminary/*` 不重命名。代价是仓库内两套命名空间并存，长期治理更乱——**不推荐**。

---

## 五、历史迁移（保留提交历史）

两个仓库各自独立，普通复制会丢 `site`/`lumine`/`sync` 的提交历史。采用 **`git subtree add`**（推荐，
不重写 Lucent 历史、可回滚、对 CI 友好）：

```bash
cd Lucent
git remote add luminary ../Luminary && git fetch luminary --tags
# 逐个目录吸收进目标位置，-P 指定落点
git subtree add --prefix=apps/site       luminary main --squash=false
git subtree add --prefix=apps/lumine     luminary main --squash=false
git subtree add --prefix=packages/sync   luminary main --squash=false
```

- **注意**：Luminary 是 monorepo，`git subtree add` 会把**整个仓库内容**塞进 `--prefix`，所以不能直接对
  `apps/site` 用整仓 subtree。**正确做法**：先用 `git filter-repo --subdirectory-filter apps/site`
  在 Luminary 的一份临时克隆里把子目录抽成独立历史，再 `subtree add` 那个临时仓；或直接对整仓
  `subtree add --prefix=_luminary-import luminary main`，再用多次 `git mv` 拆到目标位置（保留 blame）。
- 迁移后 `apps/personal` 从导入内容里删除（它只在 Luminary 独有）。
- 迁移后用 `git log --follow apps/site/<某文件>` 抽检 blame 是否连续。

> 备选：`git filter-repo --path apps/site --path apps/lumine --path packages/sync` 一次性抽出，再合入 Lucent。
> 两条路都行，**推荐 filter-repo 子目录抽取 + subtree add**，历史最干净。

---

## 六、工具链合并清单（逐项打勾）

- [ ] `pnpm-workspace.yaml`：`packages` 已含 `apps/*`/`packages/*`，**无需加成员**；合并 `allowBuilds`（§二 T6）；
      确认 `minimumReleaseAgeExclude`/`overrides`（fastify 钉版本等）保持不动
- [ ] `turbo.json`：并入 `sync:docs`(cache:false) / `verify:docs`(dependsOn sync:docs, cache:false) /
      `ci:docs`(dependsOn sync:docs,verify:docs,build / cache:false)；保留 Go/Py 任务与 `futureFlags`
- [ ] `.gitignore`：整体移植 Luminary 规则（§二 T5），去掉 `apps/personal` 与"两仓平铺"相关注释
- [ ] `.node-version`：两边都是 `26.13.0`，保留 Lucent 的即可
- [ ] `package.json`(root)：`packageManager` 保持 `pnpm@12.0.0`；**合并 scripts**——
      `sync:docs`/`verify:docs`/`ci:docs`/`contract` 等经 `--filter @lucent/site|@lucent/lumine` 转发
- [ ] 删除 `apps/personal`；删除 Luminary 专属的 `tsr.config.json` 若只服务 personal
- [ ] 根 `prepare = simple-git-hooks`：合并 lint-staged（pre-commit）+ commitlint（commit-msg）+
      `pnpm check`（pre-push，只留 lint + 文档门禁）
- [ ] `.lintstagedrc.json`（Luminary）并入，规则路径按新目录调整

### git hook 具体形态（取两家之长）

```
pre-commit   → pnpm exec lint-staged        （暂存文件格式化，快、只碰改动面）
commit-msg   → pnpm exec commitlint --edit  （Conventional Commits: type(scope): 中文摘要）
pre-push     → lint:check + docs:verify + docs:links（重活 build/test 下沉 CI，保持推送快）
```

原则：**本地快、CI 全**。放弃 Luminary 的"pre-push 跑全量 `pnpm check`"（前后端全跑太慢且与 Lucent
现状冲突）；放弃 Luminary 的 personal 相关 hook 与七牛部署脚本钩子。

---

## 七、CI 与 GitHub Pages 托管

### 7.1 技术栈变更与部署目标

**`apps/site` 由 Next.js 重建为 TanStack Start（静态 SPA）**，这一步必须**早于** Pages 切换：两套产物的目录形态完全不同，混着做会让下面每一步都对不上。

> 参照物：同仓 `apps/lumine` 已经是 Start（`@tanstack/react-start ^1.141` + `vite ^8` + `@tanstack/router-plugin`），其 `vite.config.ts` 可直接作为 site 的模板：
>
> ```ts
> tanstackStart({
>   spa: {
>     enabled: true,
>     prerender: { outputPath: '/index.html', crawlLinks: false },
>   },
>   prerender: { failOnError: false },
> });
> ```
>
> 产物落在 `dist/client/`（`index.html` + `assets/`），与 Lumine 一致。

现行（Next 形态）：`apps/site` 构建 → `out/` → 重映射 `out/_next → luminous/_next` → 上传**七牛 Kodo** + CDN。
改为（Start 形态）：`vite build` → `dist/client/` → **Lucent 仓库的 GitHub Pages**。

要点：

- **base 配置换了键**：Next 用 `NEXT_PUBLIC_BASE_PATH`，Start/Vite 用 `base`（建议环境变量 `VITE_BASE_PATH`）。项目 Pages 部署在 `https://<owner>.github.io/<repo>/`，**base 必须改成 `/Lucent/`**——注意 Vite 的 base **末尾带斜杠**，写 `/Lucent` 会拼出错误的资源 URL。
- **不再需要 `_next` 重映射**：那是 Next 把产物放在 `assets/_next/` 的专属问题；Start 产物是 `assets/*`，目录名不用改。`site.yml` 里那段重映射逻辑**整段删除**。
- **`trailingSlash` 要重新表述**：Next 的 `trailingSlash:true` 让产物变成 `docs/index.html`。Start 静态 SPA 是两条路二选一：
  - 预渲染每个路由成 `<route>/index.html`（`prerender.crawlLinks` 或显式路由清单），保留目录式路由；
  - 或纯 SPA + `index.html` 兜底（把 `index.html` 复制成 `404.html` 交给 Pages 回退）。

  **文档站必须选前者**：否则每篇文档都靠客户端路由渲染，SEO 与首屏都会退化，而文档站的核心价值恰恰是被搜索引擎收录。

- 走官方 Pages 通道：`actions/configure-pages` + `actions/upload-pages-artifact`（`path: apps/site/dist/client`）+ `actions/deploy-pages`，`permissions: { pages: write, id-token: write }`，`environment: github-pages`。**不要**再用 `gh-pages` 分支 push 的老办法。
- 产物形态自检（现 `site.yml` 那段 `fail=0 ... exit $fail`）保留，但断言对象改成 Start 的形态：`dist/client/index.html`、`dist/client/assets/`、`dist/client/api/search.json`、各文档路由的 `index.html`。
- **`.nojekyll`**：Pages 默认跑 Jekyll，会吞掉下划线开头的目录。Start 的 `assets/` 不带下划线，风险低于 Next；但只要保留任何 `_` 前缀资源就仍需 `.nojekyll`。稳妥起见由构建脚本固定产出 `dist/client/.nojekyll`。

### 7.2 域名（因 personal 删除而变化）

原拓扑：`devluo.com/` → personal；`devluo.com/luminous` → site。personal 删除后根路径空闲，两种走法：

| 方案                                        | Vite `base` | 访问形态                            | 备注                                                                |
| ------------------------------------------- | ----------- | ----------------------------------- | ------------------------------------------------------------------- |
| A. 项目 Pages（默认）                       | `/Lucent/`  | `https://<owner>.github.io/Lucent/` | 零域名成本；只需改 Vite `base`（无 `_next` 重映射）                 |
| B. 自定义域（devluo.com 挂到 Lucent Pages） | `/`（根）   | `https://devluo.com/` + `/docs`     | 需 `CNAME` 文件 + DNS；Start 侧 base 设为 `/`，文档路由保留 `/docs` |

> **待用户裁定**（见 §十一 决策点 D1）。默认按方案 A 起草，切 B 只是改 basePath 与 CNAME。

### 7.3 workflow 合并

- `site.yml`：删三仓 checkout（现只同仓）；`--filter @luminary/site` → `@lucent/site`；
  `working-directory: Luminary` → 仓库根；`node-version-file: .node-version`（根级）；
  构建命令 `next build` → `vite build`；删掉 `out/_next` 重映射步骤；上传路径 `apps/site/out` → `apps/site/dist/client`；
  部署 job 由七牛换成 `deploy-pages`。触发 `paths` 仍白名单化，务必含 `packages/sync/**`、
  `pnpm-lock.yaml`、`pnpm-workspace.yaml`、`turbo.json`。
- `lumine.yml`：filter 改名、`turbo.jsonc`→`turbo.json`、`.node-version` 根级；`rust` job 的
  `working-directory: apps/lumine/src-tauri` 不变（目录名未变）；Rust 缓存 `workspaces: apps/lumine/src-tauri` 不变。
- `codeql.yml`/`osv-scanner.yml`/`scorecard.yml`：两仓各有一份，**保留 Lucent 的**，按需补 site/lumine 的
  语言矩阵（如 Rust 是否纳入 CodeQL）。避免同一 `.github` 下重复 workflow。
- 兄弟仓 `Luminous`（Flutter）文档变更如何触发站点重建：Pages 方案下由 `Luminous` 自己的 workflow 发
  `repository_dispatch`（type `docs-updated`）到 Lucent，Lucent 的 site workflow 监听
  `repository_dispatch`。**该联动此前未接线，本次一并接上或显式登记为 TODO**。

---

## 八、文档与治理同步

- 工作区根 `AGENTS.md`/`CLAUDE.md`：仓库拓扑从"三仓"改为"Lucent monorepo（monolith/ontology/site/lumine/
  admin/contracts/sync）+ 同级独立 Luminous"。删掉"三仓必须平铺"里针对 Luminary 的部分，保留
  "Luminous 与 Lucent 仍平铺"（sync 仍跨仓读 Luminous）。
- `Lucent/AGENTS.md` 的 Repository Layout 表新增 `site`/`lumine`/`sync` 三行，并说明"`src/...` 相对
  `apps/monolith/`"的既有约定对新 app 不适用（各自 README 为准）。
- `Luminary/docs/deployment.md`、`security-and-ci.md` 的内容**迁入 Lucent**（`docs/reference/` 与
  `docs/howto/`），Luminary 版随仓库删除。
- 为本决策写 **ADR**：`docs/reference/adr/0026-luminary-absorption-and-pages-hosting.md`
  （为什么合并、为什么不保留三仓、Pages 取代七牛的理由、命名空间与 hook 口径）。
- 迁移当日向 `docs/logs/migration-log/2026-11-27.md` 追加条目（append-only，不覆写）。
- Luminary 的 `plans/*.md` 中，已执行完毕的（如 drug-analysis）随仓库删除；未竟事项若仍要跟踪，
  迁入 `Lucent/docs/TODO.md`（唯一 TODO 台账）。

---

## 九、Monorepo 治理最佳实践（落到本仓的具体做法）

业界共识的现代组合是 **pnpm workspaces + Turborepo +（按需）Changesets**；本站全为私有 app，
不发布到 registry，故 **不引入 Changesets 做版本发布**，但吸收其"变更意图可追溯"的思路用迁移日志承担。
（参考：[pnpm release management](https://pnpm.io/versioning)、Turborepo filter/`--affected` 用法、
monorepo 边界 runbook）

落到 Lucent 的具体治理项：

1. **单一事实源**：Node/pnpm/turbo 版本只在根 `.node-version`、根 `package.json#packageManager`、
   根 `turbo.json` 声明；各 app 不重复钉版本。CI 一律 `node-version-file: .node-version`。
2. **app 与 package 分层**：`apps/*` 是可部署产物，`packages/*` 是库。**库不声明会写盘的任务**
   （`sync:docs` 只能由 `apps/site` 声明——这条已写进 turbo 注释，合并时必须带上）。
3. **任务声明唯一**：同一任务只在"知情者"处声明，避免 Turbo 并发执行两个同名任务（历史上的 EPERM）。
4. **环境变量显式化**：Turbo v2 严格环境模式——`env`/`globalEnv` 进缓存哈希，`passThroughEnv` 不进。
   site 的 `VITE_BASE_PATH`、lumine 的 API base 等要在对应任务里显式声明，否则缓存命中错乱。
5. **仅跑受影响**：CI 里对 PR 用 `turbo run <task> --affected`（或 `--filter=...[origin/main]`），
   配合 `fetch-depth: 0`；main 全量。**注意**：`--affected` 依赖 git 历史，`subtree` 合并后历史完整才准。
6. **所有权（CODEOWNERS）**：新增 `.github/CODEOWNERS`，为 `apps/site`、`apps/lumine`、`apps/monolith`、
   `packages/sync` 各指一个 owner，让 review 路由可预测。
7. **边界护栏**：Lucent 已有 `arch:check`（dependency-cruiser + eslint.arch + AST）服务 `apps/monolith`；
   site/lumine 暂不强制，但**至少禁止 site 直接 import lumine**、禁止 apps 之间互相引用（走 packages）。
8. **远程缓存（可选，后期）**：CI 时间上来后接 Turborepo remote cache（Vercel 免费或 S3 兼容自建）。
   首版不接，先把 `--affected` + 本地缓存用起来。
9. **原子改动**：跨 app 的契约变更（如 Lucent API → lumine `pnpm contract`）在同一 PR 内完成并一起过门禁，
   这正是合并 monorepo 的核心收益。

---

## 十、执行步骤（建议顺序）

1. **冻结与备份**：确认两仓 `git status` 干净；打 tag `pre-absorb-<date>`。
2. **历史导入**：按 §五 用 filter-repo 抽取 + subtree 并入 `apps/site`、`apps/lumine`、`packages/sync`。
3. **删 personal**：从导入内容移除 `apps/personal`；删 Luminary 专属配置。
4. **包名重命名**：`@luminary/*` → `@lucent/*`（§四），全局改 filter。
5. **工作区/工具链合并**：`pnpm-workspace.yaml`、`turbo.json`、`.gitignore`、hooks（§六）。
6. **修路径推导**：T1/T2/T3（§二）——**这是最关键的代码改动**。
7. **CI 与 Pages**：合并 workflow，新增 `pages.yml`（§七）。
8. **文档与 ADR**：§八。
9. **验证**：§十一 验收清单全绿。
10. **清理**：删除 `Luminary` 目录/远端（**需用户显式确认**，见 §十一 D3）；删除本计划文件。

---

## 十一、验收清单

- [ ] `pnpm install` 成功，`node_modules` 结构无幽灵依赖报错
- [ ] `pnpm -r build` 成功（monolith/ontology/site/lumine/admin/contracts 全部）
- [ ] `pnpm --filter @lucent/site sync:docs && pnpm --filter @lucent/site verify:docs` **分区计数达标**
      （verify-docs 的 `min` 门槛全过——这是 T1/T3 修好的直接证据）
- [ ] `pnpm --filter @lucent/lumine contract` 能从 `Lucent/docs/reference/generated/openapi.json` 正确生成
      （T2 修好的证据；顺手修掉当前 `aiGenerated` 契约漂移）
- [ ] `pnpm --filter @lucent/lumine typecheck && lint && test && build` 全绿
- [ ] `pnpm --filter monolith lint:check && docs:verify && docs:links` 全绿（未回归）
- [ ] `apps/site` 构建产物形态自检通过（`dist/client/index.html`、`dist/client/assets/`、
      `dist/client/api/search.json`、`dist/client/.nojekyll`、各文档路由均有 `index.html`）
- [ ] `apps/site` 已切换到 TanStack Start（无 `next.config.mjs` / `next-env.d.ts` / `next` 依赖残留）
- [ ] `git log --follow` 抽检 site/lumine 文件历史连续
- [ ] 根 `AGENTS.md`/`CLAUDE.md`、`docs/deployment.md` 已更新，措辞无"三仓平铺"残留

## 十二、待用户裁定

- **D1 域名/托管形态**：GitHub Pages 项目站点（`/<repo>/`，Vite `base='/Lucent/'`）还是自定义域
  `devluo.com` 根（Vite `base='/'` + CNAME）？personal 删除后根路径空闲。
- **D2 包名前缀**：确认为 `@lucent/*`（推荐）还是保留 `@luminary/*`。
- **D3 Luminary 退役方式**：归档为只读（archive）还是彻底删除远端仓库？**属破坏性操作，执行前单独确认**。
- **D4 七牛链路**：`scripts/deploy/qiniu-upload.ps1` 在 Pages 方案下是否**删除**，还是保留作备用回滚通道？
- **D5 Luminous→Lucent 的 `repository_dispatch` 联动**：本次接线，还是登记为 `docs/TODO.md` 的延后项？

---

## 十三、回滚

- 历史用子树合入，Lucent 侧在合入前打 tag，回滚 = `git reset --hard <tag>`（仅本地未推送时）。
- 已推送则 `git revert` 对应 merge commit。
- 文档站旧路径（七牛）在切换成功并观察一版后再下线，期间 DNS/CDN 可回指。
