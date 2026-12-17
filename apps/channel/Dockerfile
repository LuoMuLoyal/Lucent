# syntax=docker/dockerfile:1.5
# lucent-channel — IM sidecar (QwenPaw plugins + Lucent ProcessHandler)
#
# Build (from Lucent root; QwenPaw local tree via additional context):
#   docker build -f apps/channel/Dockerfile \
#     --build-context qwenpaw=../tmp/QwenPaw-main \
#     -t lucent-channel:local .

FROM python:3.13-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/

WORKDIR /app

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    QWENPAW_WORKING_DIR=/app \
    QWENPAW_DEPENDENCY_STATE_DIR=/var/lib/lucent-channel/dependency-environments

COPY apps/channel/pyproject.toml apps/channel/README.md apps/channel/VENDOR.md \
     apps/channel/NOTICE apps/channel/UPSTREAM_TAG ./
COPY apps/channel/src ./src
COPY apps/channel/plugins ./plugins
COPY --from=qwenpaw . /tmp/QwenPaw-main

RUN mkdir -p /var/lib/lucent-channel/dependency-environments \
    && python -c "from pathlib import Path; p=Path('pyproject.toml'); t=p.read_text(); p.write_text(t.replace('../../../tmp/QwenPaw-main','/tmp/QwenPaw-main'))" \
    && uv sync --no-dev \
    && rm -rf /root/.cache/uv

ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8787
CMD ["lucent-channel", "--serve", "--host", "0.0.0.0", "--port", "8787"]
