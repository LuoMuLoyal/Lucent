# syntax=docker/dockerfile:1
#
# 编排器镜像 —— **独立于 monolith 的镜像**。
#
# 为什么单独一份而不是塞进仓库根的 Dockerfile：
#   - 它是 Go 二进制，与 Node 运行时（node:26-alpine + pnpm + prisma + 字体
#     资产）没有任何共用的层。混在一起会让两个镜像共用同一份 `LUCENT_IMAGE`
#     标签，升级 Node 侧就得连带重启调度进程 —— 而它本该独立发布、独立回滚。
#   - 它的构建上下文只需要 `apps/orchestrator` 与 `go.work`（为了 workspace
#     模式解析）。主镜像的构建上下文是整个仓库，二者无法共用一个最小上下文。
#   - 依赖面完全不同：这里没有 pnpm、没有 Prisma、没有 CJK 字体。
#
# 构建（在仓库根执行，上下文要能看到 go.work）：
#
#     docker build -f apps/orchestrator/Dockerfile -t lucent-orchestrator:<tag> .
#
# ⚠️ 基础镜像版本必须与 `apps/orchestrator/go.mod` / 根 `go.work` 的 `go`
#    指令对齐（当前 1.26.2）。低于它会在构建期报 `go.mod requires go >= ...`。

# ── Stage 1: build ──────────────────────────────────────────────
FROM golang:1.26-alpine AS build
WORKDIR /src

# 依赖层单独一层：源码变动时不必重新下载模块。
#
# ⚠️ 顺序有讲究：`go.work` 声明了 `use ./apps/orchestrator` 与
# `./packages/contracts/go`，Go 工具链在 workspace 模式下会**立刻解析这两个
# 目标**。所以两个 `go.mod` 必须在 `go mod download` 之前就位，
# 不能等源码 COPY 那一步 —— 否则报
# `cannot load module apps/orchestrator listed in go.work file`。
COPY go.work go.work.sum ./
COPY apps/orchestrator/go.mod ./apps/orchestrator/go.mod
COPY packages/contracts/go/go.mod packages/contracts/go/go.sum ./packages/contracts/go/
RUN --mount=type=cache,id=orch-go-mod,target=/go/pkg/mod \
    go mod download all

# 源码：只拷编排器自己的 go.sum（go.mod 已在上面）与全部源码。
# 不拷 `packages/contracts/go` 的源码 —— 编排器不 import 它，只需要目录存在。
COPY apps/orchestrator/go.sum ./apps/orchestrator/go.sum
COPY apps/orchestrator ./apps/orchestrator
RUN --mount=type=cache,id=orch-go-mod,target=/go/pkg/mod \
    --mount=type=cache,id=orch-go-build,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags '-s -w' \
      -o /out/orchestrator ./apps/orchestrator/cmd/orchestrator

# ── Stage 2: runtime ────────────────────────────────────────────
# 静态链接（CGO_ENABLED=0）→ 不需要 glibc，用 Alpine 即可。
FROM alpine:3.20 AS runtime

# `wget` 供 healthcheck 用（BusyBox 自带），`tini` 做 PID 1 处理信号转发与
# 僵尸回收 —— 编排器有 Redis 连接与采样循环要收尾，`docker stop` 必须干净。
RUN apk add --no-cache tini \
 && addgroup -S lucent \
 && adduser -S lucent -G lucent

WORKDIR /app
COPY --from=build --chown=lucent:lucent --chmod=755 /out/orchestrator /app/orchestrator

# 只读根 + 丢 cap + 非 root：与 app/worker 相同的安全基线。
USER lucent
EXPOSE 3100
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["/app/orchestrator"]