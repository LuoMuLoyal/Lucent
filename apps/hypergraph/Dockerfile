# knowledge-hypergraph —— TypeDB 知识超图谱服务
#
# 构建（需要外网拉依赖；本服务没有 git 依赖，比 ontology 侧车简单）：
#   docker build -f apps/hypergraph/Dockerfile -t lucent-hypergraph:latest apps/hypergraph
#
# 上下文是 **apps/hypergraph 自身**而不是仓库根：本服务是独立项目（不进 uv
# workspace），依赖全部来自 PyPI，没有需要工作区锁的成员关系。等 3.14 的工作区
# 锁能重新生成后，若把本服务并入 workspace，这一行随之改回仓库根。
#
# 为什么用 3.14：脚手架生成的代码（PEP 695 泛型）与 pyproject 的 requires-python
# 都是 3.14；semantica 那边另有镜像，两者互不影响。

# ── Stage 1: 依赖 ────────────────────────────────────────────────────
FROM python:3.14-slim AS deps

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

# 先只 COPY 清单：改业务代码时这一层仍命中缓存。
COPY pyproject.toml ./
RUN uv sync --no-dev --no-install-project

# ── Stage 2: 运行时 ──────────────────────────────────────────────────
FROM python:3.14-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/

RUN groupadd --system --gid 1001 hypergraph \
    && useradd --system --uid 1001 --gid hypergraph --create-home hypergraph

WORKDIR /app
COPY --from=deps --chown=hypergraph:hypergraph /app/.venv /app/.venv

# 契约存根随源码一起进镜像（protoc 的产物已提交，镜像里不需要 protoc）。
COPY --chown=hypergraph:hypergraph knowledge_hypergraph ./knowledge_hypergraph
COPY --chown=hypergraph:hypergraph composition ./composition
COPY --chown=hypergraph:hypergraph pyproject.toml README.md ./
RUN VIRTUAL_ENV=/app/.venv uv pip install --no-deps --no-build-isolation -e . \
    && find /app -name '__pycache__' -type d -prune -exec rm -rf {} +

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

# 配置一律来自环境变量（compose 的 env_file），镜像里不带凭据。
USER hypergraph
EXPOSE 1730

# 健康检查走 gRPC 的 Health，不带凭据（那正是它不鉴权的原因）。
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=10 \
    CMD python -c "import grpc; grpc.channel_ready_future(grpc.insecure_channel('127.0.0.1:1730')).result(timeout=4)" || exit 1

CMD ["python", "-m", "composition"]
