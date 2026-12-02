# syntax=docker/dockerfile:1

# ── Stage 1: deps ──────────────────────────────────────────────
FROM node:26.13-alpine AS deps
# 直接装 pnpm，不经 corepack。corepack 会在每条 `pnpm ...` 时临时去 registry
# 下载 pnpm 二进制，arm64 走 @pnpm/exe.linux-arm64-musl，30 秒超时就整个 build
# 失败（`Could not download the pnpm 12.0.0 binary: timed out after 30s`）。
# 显式安装走 npm 自身的重试与缓存，且只装一次。版本与 package.json#packageManager 一致。
RUN npm install --global pnpm@12.0.0
WORKDIR /app
# pnpm-workspace.yaml 携带 overrides（stack-trace 固定版本）等工作区配置；
# 缺失会导致 pnpm install --frozen-lockfile 报 ERR_PNPM_LOCKFILE_CONFIG_MISMATCH。
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

# ── Stage 2: builder ───────────────────────────────────────────
FROM node:26.13-alpine AS builder
# See the deps stage: pnpm is installed directly rather than through corepack.
RUN npm install --global pnpm@12.0.0
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# The app is a workspace member, so the builder needs the workspace manifest
# alongside the app's own files: pnpm resolves `monolith`'s dependencies through
# the root lockfile and node_modules layout.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/monolith/package.json ./apps/monolith/package.json
COPY apps/monolith/prisma ./apps/monolith/prisma
COPY apps/monolith/prisma.config.ts ./apps/monolith/prisma.config.ts
COPY apps/monolith/tsconfig.json apps/monolith/tsconfig.build.json apps/monolith/.swcrc apps/monolith/nest-cli.json ./apps/monolith/
COPY apps/monolith/src ./apps/monolith/src
# PDF 用的 CJK 静态字体（`nest build` 的 assets 配置会把它复制进 dist/fonts/）。
# 它是本仓库的构建产物而非 node_modules 资产，必须显式带进来，否则运行时会
# 回退到可变字体、每份 PDF 多背 ~24 MB。
#
# ⚠️ 字体文件被 gitignore（22 MB 二进制不入库），**构建上下文里没有**，直接
# `COPY apps/monolith/assets` 会因源路径不存在而失败（实测 CI：
# `failed to calculate checksum of ref ...: "/apps/monolith/assets": not found`）。
# 两处配套：
#   1. `assets/fonts/.gitkeep` 让目录始终存在于上下文（空目录也能 COPY）；
#   2. 这里先跑取字体脚本，只依赖 Node 内置（fetch + fs）。脚本自带降级语义
#      ——拉不到就 warn 并回退可变字体，不会让镜像构建失败。
COPY tools/fonts ./tools/fonts
RUN node tools/fonts/fetch-pdf-font.mjs
COPY apps/monolith/assets ./apps/monolith/assets
# 生成 Prisma Client（输出到 generated/prisma，由 schema.prisma output 字段决定）
# 使用 pnpm prisma:generate 而非直接 prisma generate：prisma 7 的 prisma-client
# provider 只生成 .ts 文件，prisma:generate 脚本会额外运行
# prisma/fix-generated-prisma-internal.ts（已随 prisma/ COPY 进镜像）
# 将 .ts 编译为 .js（运行时 dist/ 中的 import() 需要 .js 文件）
# prisma.config.ts requires DATABASE_URL to load; the build stage doesn't
# connect to a database, but prisma generate needs it for config validation.
ENV DATABASE_URL=postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder?schema=public
RUN pnpm --filter monolith prisma:generate
# 编译 TypeScript（nest build 会根据 assets 配置复制 i18n JSON 到 dist/）
RUN --mount=type=cache,id=swc,target=/root/.swc \
    pnpm --filter monolith build
# 剪出生产依赖。`pnpm prune` is workspace-level and takes no `--filter`: it prunes
# the root node_modules against the workspace manifests, which is the tree the
# production stage copies.
RUN pnpm prune --prod --ignore-scripts
# ── 运行时瘦身 ─────────────────────────────────────────────────
# 只删除运行时不会读取的文件与包；每一项都在容器内用真实请求验证过
# （prisma migrate deploy + /api/v1/health 深探针 + /admin），依据见
# docs/logs/migration-log/2026-09-18.md（原验证清单还含 /api/docs 与
# /scalar/standalone.js，二者已随 Scalar 退役移除）。
RUN set -eux; \
    # 1) source map：仅调试器 / --enable-source-maps 会读，生产运行不加载
    find node_modules apps/monolith/dist -name '*.map' -type f -delete; \
    # 2) 包内文档：保留 LICENSE/NOTICE/COPYING 以合规
    find node_modules -name '*.md' -type f \
      ! -iname 'LICENSE*' ! -iname 'NOTICE*' ! -iname 'COPYING*' -delete; \
    # 3) Prisma query compiler：本项目只用 PostgreSQL，其余数据库的
    #    wasm-base64 副本（4~5 MB × js/mjs × fast/small）全部删除
    find node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/runtime \
      -name 'query_compiler_*wasm-base64.*' ! -name '*postgresql*' -delete; \
    # 4) 字体包自带的 woff2 未被引用：pdf-fonts.ts 只 require.resolve OTF
    rm -f node_modules/.pnpm/@fontpkg+source-han-sans-sc-vf@*/node_modules/@fontpkg/source-han-sans-sc-vf/*.woff2; \
    # 5) swagger-ui-dist：@nestjs/swagger 仅在 SwaggerModule.setup() 里 require，
    #    而本项目只用 createDocument() 导出 spec（pnpm export:openapi），
    #    从未调用 setup()，因此这份 UI 资产运行时不会被读取。
    rm -rf node_modules/.pnpm/swagger-ui-dist@*; \
    # 6) 清理因删包而悬空的 pnpm 符号链接（busybox find 没有 -xtype）
    find node_modules -type l | while read -r link; do \
      [ -e "$link" ] || rm -f "$link"; \
    done

# ── Stage 2b: admin console ────────────────────────────────────
# The administration SPA is an independent pnpm project (Lucent/admin) with its
# own lockfile; it is built here and copied into the runtime image at
# /app/admin/dist, which is the default ADMIN_CONSOLE_DIR resolved by
# src/admin-console/setup.ts.
FROM node:26.13-alpine AS admin-console
# See the deps stage: pnpm is installed directly rather than through corepack.
RUN npm install --global pnpm@12.0.0
WORKDIR /app/admin
COPY admin/package.json admin/pnpm-lock.yaml admin/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-admin,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts
COPY admin/tsconfig.json admin/tsconfig.app.json admin/tsconfig.node.json \
     admin/vite.config.ts admin/index.html ./
COPY admin/src ./src
COPY admin/public ./public
RUN pnpm build

# ── Stage 3: production ────────────────────────────────────────
FROM node:26.13-alpine AS production
RUN apk add --no-cache tini curl
WORKDIR /app
# 创建非 root 用户
RUN addgroup -S lucent && adduser -S lucent -G lucent
# 保持 /app 归 lucent：运行时可能在工作目录下写入生成物（如临时字体/缓存文件）。
# 只改这一个目录的属主（元数据层，几十字节），
# 不做 `chown -R`——那会把整份 node_modules 复制成一个新层。
RUN chown lucent:lucent /app
# rnacos 客户端 SDK 会写 ~/nacos（配置缓存）与 ~/logs/nacos（SDK 日志），
# compose 把两个命名卷挂在这两个路径上。命名卷**首次创建时**会从镜像目录复制内容
# 并继承属主，因此这里必须先建好目录并归 lucent；否则卷以 root 初始化，非 root 的
# SDK 写日志会 panic（2026-11-03 生产实测：容器崩溃循环 21 次）。
# 存量机器上的旧卷不会因此自动修复，需一次性 chown（见 docs/howto/deploy.md）。
RUN mkdir -p /home/lucent/logs/nacos /home/lucent/nacos \
    && chown -R lucent:lucent /home/lucent
# 生产依赖（已 prune + 瘦身）
# 全部用 COPY --chown 落地：此前在末尾 `RUN chown -R /app` 会把整份 /app
# （含 1.4 GB node_modules）复制成一个新层，未压缩镜像因此翻倍。
COPY --chown=lucent:lucent --from=builder /app/node_modules ./node_modules
# 编译产物（含 dist/i18n/ 翻译文件）。生成物落在 workspace 成员目录下。
COPY --chown=lucent:lucent --from=builder /app/apps/monolith/dist ./apps/monolith/dist
# 管理控制台 SPA（后端在 /admin 同源挂载;默认目录即 /app/admin/dist）
COPY --chown=lucent:lucent --from=admin-console /app/admin/dist ./admin/dist
# Prisma 生成的客户端（schema.prisma output = ../generated/prisma，即 apps/monolith/generated/）
# package.json imports 字段 "#generated/*": "./generated/*" 依赖此路径
COPY --chown=lucent:lucent --from=builder /app/apps/monolith/generated/prisma ./apps/monolith/generated/prisma
# Prisma schema + config（migrate 独立步骤用，见 Phase 3）
COPY --chown=lucent:lucent apps/monolith/prisma ./apps/monolith/prisma
COPY --chown=lucent:lucent apps/monolith/prisma.config.ts ./apps/monolith/prisma.config.ts
# src/config/env/env-file-paths.ts — prisma.config.ts 的导入依赖
COPY --chown=lucent:lucent --from=builder /app/apps/monolith/src/config/env/env-file-paths.ts ./apps/monolith/src/config/env/env-file-paths.ts
# 工作区清单与成员清单（启动时 `node apps/monolith/dist/main` 依赖 workspace 结构）
COPY --chown=lucent:lucent package.json pnpm-workspace.yaml ./
COPY --chown=lucent:lucent apps/monolith/package.json ./apps/monolith/package.json
# 启动入口:先 prisma migrate deploy 再启动应用(见脚本头注释)
COPY --chown=lucent:lucent --chmod=755 entrypoint.sh ./entrypoint.sh
# Mem0 sidecar 的 database + pgvector 引导（entrypoint 在 MEM0_ENABLED=true 时调用）。
# 以 `.ts` 交付：Node 26 原生剥离类型，仓库也禁止 `.js`（pre-commit 的 check-no-js
# 会拦）。它 import 的 `pg` 由上面 COPY 的 node_modules 提供。
COPY --chown=lucent:lucent apps/monolith/scripts/db ./apps/monolith/scripts/db
# 运行时只写 stdout(容器收集)+ VictoriaLogs(见 compose.yaml),
# 不再需要容器内日志目录。
USER lucent
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["/app/entrypoint.sh"]
