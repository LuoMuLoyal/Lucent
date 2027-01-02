---
title: 清理仓库内未使用的 vendored 资源、Lumine 模板图片并收敛 Git 历史
---

# 清理仓库内未使用的 vendored 资源、Lumine 模板图片并收敛 Git 历史

> 状态：**待实施**。2027-01-02 起草。
> 范围：`Lucent` 仓库工作树（HEAD）清理、依赖升级机器人分支 rebase、
> 仅保留 `main` / `develop` 分支、全历史路径清除、作者身份与提交信息规范化、
> 远端 force-push。不改构建产物目录
> （`node_modules/`、`target/`、`dist/`、`.turbo/`、`graphify-out/`）。
> 实施完毕后删除本文件（`plans/README.md`）；其它文档不要链接本路径。

## 一、现状（2027-01-02 调查结论）

- HEAD 追踪 7756 个文件、156.0 MB：`apps/cli/third_party/` 113.4 MB（3222 文件，72.7%），
  其余全部 42.6 MB。
- `.git` 70 MB：pack 61.34 MiB，其中 `apps/cli/third_party` 占 36.8 MB（约 62%）；
  `main` / `develop` 共 3157 个 commit（`main` 是 `develop` 的祖先，`develop` 领先 723 个
  commit；本地 `develop` 还领先 `origin/develop` 1 个 commit）。
- 分支与 tag 过多：
  - 本地除 `main` / `develop` 外还有 18 个分支（`backup/*`、`feat/*`、`chore/*`、
    `refactor/module-short-names`）。
  - 远端除 `main` / `develop` 外还有 16+ 个分支：16 个 `dependabot/*`、2 个 `cursor/*`、
    1 个 `docs/*`、1 个 `feat/monorepo-foundation` 等。
  - 3 个 tag：`backup/develop-before-recover`、`backup/tickets-wake-20261215-1330`、
    `pre-absorb-2026-11-30`，均为备份用途，不是发布 tag。
- 依赖升级机器人提交：远端存在 16 个 `dependabot/*` 分支（日期 2027-01-01），均未合入
  `develop`；包含重复目标（`aws-sdk/s3-request-presigner` 3.1160.0 / 3.1198.0、
  `langchain` 两个分支、osv-scanner 2.7.1 / 2.8.1）与单项目升级（docker node、
  actions/checkout、setup-node、upload-artifact、pnpm/action-setup、react-checkbox、
  react-direction、xyflow/react、prisma、nestjs、oxlint、langsmith、dev-tools）。
- Cursor 提交：`main` / `develop` 可达历史中有 **10** 个 `Cursor Agent
<cursoragent@cursor.com>` commit，全部位于 2026-12-02 前后与 12-06、12-25；另有 2 个
  Cursor commit 只在将被删除的远端 `cursor/*` 分支上。
- 历史提交信息问题（`main` / `develop` 可达）：
  - 无 Conventional Commits type 的非生成提交：1 个带零宽字符前缀的
    `​refactor(architecture)!: 合入四层架构迁移与认证/用药能力重构​`，以及
    git subtree 生成的 `Add 'services/ontology/' from commit '956e7a96...'`。
  - 含内部阶段编号/代号的提交：`docs(plan): AGE 计划状态同步为 P0-P5 已落地、P2 剩余为
sidecar 镜像`、`fix(medicines): 缓存读写失败降级而非抛错(W2)`。
  - 其余 11 个 `Merge pull request ...` / `Merge branch ...` 为 GitHub 生成的合并提交信息，
    Dependabot 的 `chore(deps...)` 为机器生成，均属“生成的提交信息”。
- `apps/cli/third_party/codewhale`（MIT，vendored 快照）内：
  - 图片合计 15.46 MB（28 个 PNG + 11 个 SVG/字体/rgba 等）。其中
    `vendor/codewhale-ratatui/assets/whale-girl/page-00.png` ～ `page-08.png`
    共 9 张、约 **14.94 MB**，仅被 `PROMPT.md` / `manifest.json` 的描述提及：
    Rust 源码、测试与 `Cargo.toml` 的 `include` 清单都不引用这些页面图。
    同目录 `terminal.rgba`（1.27 MB）由 `player.rs` 通过 `include_bytes!` 引用，
    `avatar.json` 同样由 `player.rs` 读取，**必须保留**。
  - `crates/plugins/assets/agent-teams/assets/agent-teams/*.png` 由
    `crates/plugins/src/builtin.rs` 的 `include_bytes!` 引用；
    `crates/app-server/src/runtime_web/codewhale-192.png`、
    `fleet_preview/{mark.svg,Geist-*.woff2}`、`crates/engine/tests/fixtures/ocr_hello.png`、
    `crates/tui/assets/mark-*.png` 等均有源码或测试引用，**不在清理范围**。
  - JSON 合计 6.37 MB（343 个）。大文件集中在本地化 locales、config assets、
    protocol schema 与测试 fixtures；其中 fixtures 常由目录扫描或测试名动态发现，
    不能只按“没搜到字面引用”判断。字面引用扫描中剩余未命中的 JSON 总量不足 0.1 MB。
- `apps/lumine/public/tanstack-dashboard.png`：3.03 MB，是 TanStack 模板遗留的默认
  Open Graph 分享图。唯一引用在 `apps/lumine/src/config/site.ts` 的 `ogImage`，
  由 `apps/lumine/src/lib/seo.ts` 输出到 `og:image` / `twitter:image`。
- `.gitattributes` 已将 `apps/cli/third_party/**` 标为 `linguist-vendored=true`，
  清理不影响 GitHub 语言统计。

## 二、硬规则（实施验收口径）

1. **只删有证据无用的文件**：删除前必须同时确认：
   - 源码、构建脚本、清单、测试中没有对它的路径/文件名的有效引用；
   - 不被目录扫描、`include_dir`、测试夹具发现机制或运行时资源加载使用；
   - 删除后相关编译与测试通过。
2. **保留运行时资源与许可证**：不得删除 `include_bytes!`/`include_str!` 引用的资源、
   locale JSON、config assets、protocol schema 与仍在使用的测试 fixtures；
   保留 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与上游来源说明。
3. **vendored 改动必须记账**：对 `third_party/codewhale` 的每个删除都在
   `apps/cli/VENDOR.md` 记录文件、原因与 upstream patch status（本地裁减）。
4. **不留悬空引用（仅限 vendored 文档与清单）**：删除 vendored 图片后同步修正
   `PROMPT.md`、`manifest.json` 等说明文件，文档内不得留下死路径。
   **不动 `apps/lumine/src/`（`site.ts` 的 `ogImage` 保留）与 `apps/site/`。**
5. **分支只留 `main` / `develop`**：依赖升级机器人分支先 rebase 并合并/验证完毕，
   之后除 `main` / `develop` 外的本地分支、远端分支与备份 tag 全部删除。
6. **历史改写是必做步骤**：
   - 改写前必须在仓库外做完整 bundle 备份与 refs 基线；
   - 清除本计划删除路径的全历史 blob；
   - 将全部 `Cursor Agent <cursoragent@cursor.com>` 的作者与提交者改为
     `Luo <2508015296@qq.com>`；
   - 规范化历史提交信息：没有 type、含内部阶段编号/代号、含不可见字符的普通提交，
     除“生成的提交信息”外全部改为 Conventional Commits（`type(scope): 中文摘要`）；
   - 不得顺手改写其他历史、不得改写自动生成的提交信息。
7. **生成的提交信息保持原文**：GitHub 合并提交（`Merge pull request ...`、
   `Merge branch ...`）、git subtree 导入（`Add 'services/ontology/' from commit ...`）、
   Dependabot 升级提交（`chore(deps): bump ...` / `chore(deps-dev): ...`）不改写；
   若 Dependabot rebase 后重新生成消息也保持其原文。
8. **构建产物不手动删**：`apps/lumine/dist/` 与 `.turbo/` 里的副本由构建重新生成，
   不纳入提交；必要时重新 build 覆盖。

## 三、实施步骤

### 3.1 依赖升级机器人分支 rebase（先做）

1. 以最新本地 `develop` 为基线，逐个处理远端 `dependabot/*` 分支：
   - 先 `git fetch origin --prune` 获取全部分支最新状态；
   - 同一依赖多个分支只保留最新版本（aws-sdk 取 3.1198.0、osv-scanner 取 2.8.1、
     langchain 按体积与兼容性取较新者），旧版本分支直接放弃；
   - 对每个保留分支执行 `git rebase develop`（或基于 develop 建临时分支后
     `git cherry-pick` 原 Dependabot commit），解决 `pnpm-lock.yaml` / 配置冲突；
   - 保持 Dependabot 生成的提交原文不被手工改写。
2. 每个 rebase 后的升级按仓库门禁验证：
   `pnpm install`（更新锁文件按需）、`pnpm typecheck`、`pnpm lint:check`、
   `pnpm test:ci`；涉及 Actions / Docker / 依赖清单的再做对应配置检查。
   验证通过后合并入 `develop`（线性合并或保留其 commit，按 PR 流程执行）。
3. 全部可用升级进入 `develop` 后，本地 `main` 快进到 `develop`
   （当前 `main` 是 `develop` 祖先，只做 fast-forward），确保两分支内容一致。
4. 放弃未采用的 Dependabot 分支，留待 3.3 统一删除。

### 3.2 清理仓库内未使用资源（HEAD 提交）

#### 3.2.1 vendored 图片清理（`apps/cli/third_party/codewhale`）

1. 删除 `vendor/codewhale-ratatui/assets/whale-girl/page-00.png` ～ `page-08.png`
   共 9 张（约 14.94 MB）。
2. 同步处理它们的溯源附属文件（倾向方案）：
   删除 `assets/whale-girl/sources/page-*.prompt.txt`（仅描述已删页面），
   从 `manifest.json` 移除 `pages` 数组中的对应条目，并把 `PROMPT.md` 改写为
   「vendored 副本已裁掉页面 PNG，只保留运行时用的 `terminal.rgba` / `avatar.json` /
   `player.rs`；上游保留完整页面图」的简短说明。
   若保留 `manifest.json` 与 `PROMPT.md`，必须注明文件已裁减，不得继续声称页面图存在。
3. 保留 `terminal.rgba`、`avatar.json`、`player.rs` 以及 `codewhale-ratatui/Cargo.toml`
   中现有 `include` 条目。
4. 在 `apps/cli/VENDOR.md` 追加「Local asset trim」记录，写明删除清单与原因。
5. 验证：`cargo check -p codewhale-ratatui -p lucent-cli`；
   运行 `cargo test -p codewhale-ratatui`（至少 `whale-girl` 相关 avatar 测试）。

#### 3.2.2 vendored JSON 审计与清理（小体量、低风险）

1. 生成只读候选清单：对 `apps/cli/third_party/codewhale` 下全部 `.json`，
   按**相对路径 + 文件名**在 `.rs/.toml/.mjs/.js/.ts/.json/.yml/.yaml/.py/.html/.md`
   中检索引用；排除自引用与构建/产物目录。
2. 对无字面引用的候选逐个人工复核是否属于动态加载：
   - 检查是否存在 `read_dir`、目录 glob、`include_dir!`、`include_str!` 拼接路径、
     `build.rs`、`package.json` 资源拷贝、测试夹具按目录发现等用法；
   - 检查是否是被 `tests/fixtures` 目录整体加载的 conformance/golden/case 数据。
3. 只删除复核确认无消费者、且不参与任何测试夹具的 JSON；
   预计可删量极小（不足 0.1 MB），若找不到确凿无用的文件则本步不删任何 JSON。
4. 验证：`cargo test --workspace --no-run` 能编译全部测试；
   对改动涉及的 crate 跑 `cargo test`；必要时用 `git grep` 复查无死引用。

#### 3.2.3 Lumine 模板分享图清理（`apps/lumine`）

1. **只删除文件** `apps/lumine/public/tanstack-dashboard.png`（3.03 MB）。
2. **不改动 `apps/lumine/src/` 下任何代码**：保留 `src/config/site.ts` 中的 `ogImage`
   字段与 `src/lib/seo.ts` 的全部逻辑；不改 `apps/site`。
3. 不改 `apps/lumine/dist`、`.turbo` 里的旧副本；构建后自然消失。
4. 验证：仅确认目标文件已删除且 `git diff --stat` 中没有 `apps/lumine/src/` 或
   `apps/site/` 的改动。

### 3.3 文档、提交与分支清理（历史改写前）

1. `docs/logs/migration-log/2027-01-02.md` 按日**追加**当日条目（不覆写已有行），
   记录清理范围、依赖升级与后续历史改写结论。
2. 跑 `pnpm docs:verify` 与 `pnpm docs:links`，确保没有悬空路径。
3. 检查 `git status` / `git diff --stat`，确认清理提交只包含计划内删除与 vendored 说明修正，
   且没有 `apps/lumine/src/` 与 `apps/site/` 的改动；
   按 Conventional Commits 分提交（例如 `chore(cli): 裁减 vendored Codewhale 未使用页面图`
   与 `chore(lumine): 删除模板默认分享图`）。
4. 删除分支/tag 前先做完整备份与基线记录：
   - 确认 `git filter-repo` 可用；不可用则安装（如 `pipx install git-filter-repo`）
     或使用等价的 `git-filter-repo` 单文件；记录版本；
   - 在仓库外创建全量 bundle：`git bundle create ../Lucent-pre-rewrite-2027-01-02.bundle --all`
     （必须覆盖当时的全部分支、tag 与历史）；
   - 记录 `git show-ref` 与 `git count-objects -vH` 作为回滚基线。
5. 删除所有非 `main` / `develop` 的本地分支与 tag：
   `git branch -D` 删除全部 `backup/*`、`feat/*`、`chore/*`、`refactor/*` 等；
   `git tag -d` 删除三个备份 tag。
6. 删除远端所有非 `main` / `develop` 分支（含全部 `dependabot/*`、`cursor/*`、
   `docs/*`、`feat/monorepo-foundation`）：
   `git push origin --delete <branch>` 逐批执行；之后 `git fetch origin --prune`，
   确认 `git branch -a` 只剩 `main` / `develop`（含 `origin/*`）。
7. 历史改写前，把本计划文件临时移出仓库或删除，确认 `git status` 干净，且清理提交
   已同时存在于 `main` 与 `develop`。

### 3.4 全历史改写与 `.git` 收缩

1. **备份已在 3.3 第 4 步完成**：确认仓库外 bundle 存在且包含删分支前的全部 refs；
   如尚未备份则先补做，不得跳过。
2. **路径清除清单**：把 3.2.1～3.2.3 实际删除并提交的路径写入清单（每行一个），至少包含：
   - `apps/cli/third_party/codewhale/vendor/codewhale-ratatui/assets/whale-girl/page-00.png`
     至 `page-08.png`（若删除了 prompt sidecar / JSON 也一并列入）；
   - 3.2.2 中确认删除的 JSON 路径；
   - `apps/lumine/public/tanstack-dashboard.png`。
3. **Cursor 作者身份修正**：
   - 准备 mailmap 文件，把 `Cursor Agent <cursoragent@cursor.com>` 映射为
     `Luo <2508015296@qq.com>`（author 与 committer 都映射；仅改 Cursor 这一身份，
     不动其他作者）；
   - 检查这些 commit 的 body 是否含 `Co-authored-by: Cursor Agent ...`，如有则同步移除。
4. **提交信息规范化**：
   - 先产出需要改写的提交清单（`main` / `develop` 可达、排除第 7 条硬规则中的生成信息），
     逐条确认新文案并保存映射表：
     - 零宽字符清理：`​refactor(architecture)!: 合入四层架构迁移与认证/用药能力重构​`
       → `refactor(architecture)!: 合入四层架构迁移与认证/用药能力重构`；
     - 去掉阶段编号/代号：`docs(plan): AGE 计划状态同步为 P0-P5 已落地、P2 剩余为
sidecar 镜像` → 去掉 `P0-P5` / `P2` 的等价文案；
       `fix(medicines): 缓存读写失败降级而非抛错(W2)` → 去掉 `(W2)`；
     - 其他任何无 type（非生成）、含内部阶段编号/代号（如 `P2`、`W1`、`B4`、`Phase X`、
       `阶段N` 等，注意区分 `P2002` 这类 Prisma/技术错误码，不能误改）、
       含不可见字符的提交统一规范化为 `type(scope): 中文摘要`，保留 breaking `!`；
   - 通过 `git filter-repo` 的 `--message-callback`（或 `--replace-message` 映射）实施；
     同时保留作者/提交者日期与 commit body 中未要求改写的 trailer（如 Dependabot 的
     co-authored-by）。
5. **一次性改写全 refs**（在 `Lucent/` 根执行）：
   - `git filter-repo --invert-paths --paths-from-file <清单> --mailmap <mailmap> \
--message-callback <脚本> --force`；
   - `--force` 会移除 `origin` remote，改写后重新
     `git remote add origin git@github.com:LuoMuLoyal/Lucent.git` 并设置 tracking；
   - 确认改写后只存在 `main` / `develop` 两个本地分支，二者指向同一提交或保持
     原先后关系（`main` 可 fast-forward 到 `develop`）。
6. **彻底清除旧对象**：
   - `git reflog expire --expire=now --all`；
   - `git gc --prune=now`（需要时 `--aggressive`）；
   - 检查 `.git/objects/pack` 与 `git count-objects -vH`，确认包体明显下降。
7. **推送改写后的历史**：
   - `git push --force origin main develop`（其他分支已在 3.3 删除，不再推送）；
   - 通知协作者必须重新 clone（不能 pull/rebase 旧分支）；
   - 如 GitHub 保护分支禁止 force-push，先临时调整规则并在推送后恢复；
   - 旧 PR / GitHub 内部引用可能短期保留旧对象，记录待 GitHub 侧回收。
8. **验证**：
   - `git branch -a` 只剩 `main` / `develop`（及 `origin/main`、`origin/develop`），
     无 tag、无 `backup/*`、无 `dependabot/*`、无 `cursor/*`；
   - `git rev-list --objects --all | grep` 清单内路径无命中；
   - 全部 commit 中 `git log --all --format='%an <%ae>|%cn <%ce>' | grep -i cursor`
     无命中；
   - 扫描全部提交信息：除生成的合并/subtree/Dependabot 提交外，均符合
     `^[a-z]+(\([^)]*\))?!?: `，且无内部阶段编号/不可见字符；
   - 改写前后 HEAD 树内容一致（与备份 bundle 对比 `git diff`）；
   - `cargo check --workspace --locked` 与 Lumine 检查通过；
   - `.git` 体积下降，HEAD 文件清单符合 3.2 预期。

## 四、验收与预期效果

- HEAD 追踪体积预计从 156.0 MB 降到约 **138 MB**（减少约 18 MB）：
  - `third_party` 图片约 -14.94 MB，另有极小的 provenance/JSON 调整；
  - `apps/lumine/public/tanstack-dashboard.png` -3.03 MB（仅删除文件，`site.ts` 的
    `ogImage` 保持不动）。
- 历史改写后 pack 中对应 blob 被清除：预计压缩体积减少约 17 MB 以上
  （whale-girl PNG 压缩后约 14.4 MB，Lumine PNG 压缩后约 2.9 MB），
  同时删除全部旧分支 / tag 与 reflog / 旧 pack 后，`.git` 应从 70 MB 降到约 45 MB 或更低
  （以实测为准）。
- 分支仅剩 `main` / `develop`；依赖升级机器人的有效提交已 rebase 进 `develop`；
  历史中无 Cursor 作者，普通提交信息符合 Conventional Commits 且无内部代号。
- Rust workspace 检查通过；`apps/lumine/src/` 与 `apps/site/` 无改动；GitHub 语言统计不变。
- 远端历史已 force-push 完成，本地与远端不再包含被删路径的历史 blob。

## 五、待确认项

1. `whale-girl` 的 provenance 文件（`PROMPT.md`、`manifest.json`、`sources/*.prompt.txt`）
   是保留并改写说明，还是连同已删页面的 prompt 一起删除？（推荐：删 prompt sidecar、
   `manifest.json` 去掉 pages 条目、`PROMPT.md` 改写说明。）
2. `apps/lumine/public/tanstack-dashboard.png` 删除后，`site.ts` 的 `ogImage` 仍指向
   `/tanstack-dashboard.png`（按要求不改 `site`）。本轮接受该状态，是否需要补图或调整
   由你另定。
3. `langchain` 有两个 Dependabot 分支（`4b4885ff4a` 与 `884c8109df`），需在 rebase 时确定
   采用哪一个（或两者依次合并）；`aws-sdk` / `osv-scanner` 采用最新版本并放弃旧分支。
4. 历史提交信息规范化的最终文案清单需在执行 3.4 前确认（涉及零宽字符提交与两个含
   `P0-P5` / `W2` 的提交）；如还有其他内部项目代号（不在阶段编号正则内），需在清单
   复核时一并指出。
