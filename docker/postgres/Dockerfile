# lucent-db — Lucent 的 PostgreSQL 镜像（pgvector + zhparser）
#
# 这就是三环境 compose 里 `postgres` 服务所用的镜像：Lucent 主库本身。
# 图后端自 ADR-0022 起是 Neo4j，与本镜像无关；AGE 已于 2026-10-01 整体移除。
#
# 构建：
#   docker build -t lucent-db:19 docker/postgres
#
# 主版本由 PG_MAJOR 驱动（基底 tag、apt 包名、各安装路径都从它派生），
# 升版本时只改默认值，不必再逐行替换 `18`。
#
# 基底已含 pgvector（Lucent 自身向量检索用），这里再编译 zhparser。
#
# zhparser 提供中文分词（基于 SCWS），用于中文药品检索：现有检索走
# `search_text ILIKE '%q%'`（pg_trgm），不做词边界切分，因此「阿司匹林 肠溶」
# 这类多词/乱序查询无法命中。zhparser 的上游 CI 只覆盖到 PG16，本镜像在
# 更高版本上编译通过与否由构建本身把关（失败即 build 中断，不会产出半成品镜像）。

ARG PG_MAJOR=19

# ── zhparser 构建阶段 ──────────────────────────────────────────
FROM pgvector/pgvector:pg${PG_MAJOR} AS builder

ARG PG_MAJOR

# xz-utils unpacks the SCWS tarball (bz2) for zhparser.
RUN apt-get update \
    && apt-mark hold locales \
    && apt-get install -y --no-install-recommends \
        build-essential \
        autoconf \
        automake \
        libtool \
        "postgresql-server-dev-${PG_MAJOR}" \
        zlib1g-dev \
        curl \
        ca-certificates \
        xz-utils \
    && rm -rf /var/lib/apt/lists/*

# SCWS — zhparser's tokenizer backend. Built from source because Debian/Ubuntu
# ship no libscws package. Installs to /usr/local/lib/libscws.so.
#
# 源选择：GitHub 的 tag 包只带 `configure.ac`，需 autoreconf 现场生成 configure
# （实测可用）；xunsearch 的发行包已含 configure，但该站在构建容器里频繁
# 中途断开（curl 18: transfer closed）。故 Git 源优先，xunsearch 作为回退。
ARG SCWS_VERSION=1.2.3

RUN set -eux; \
    mkdir -p /tmp/scws; \
    ok=0; \
    for u in \
        "https://codeload.github.com/hightman/scws/tar.gz/refs/tags/${SCWS_VERSION}" \
        "https://www.xunsearch.com/scws/down/scws-${SCWS_VERSION}.tar.bz2" ; do \
      rm -rf /tmp/scws/* /tmp/scws.dl; \
      if ! curl -fsSL --retry 5 --retry-all-errors --retry-delay 3 \
             --connect-timeout 20 --max-time 180 "$u" -o /tmp/scws.dl; then \
        echo "download failed: $u"; continue; \
      fi; \
      if [ "$(head -c 3 /tmp/scws.dl | od -An -tx1 | tr -d ' \n')" = "425a68" ]; then \
        tar -xjf /tmp/scws.dl -C /tmp/scws --strip-components=1 || continue; \
      else \
        tar -xzf /tmp/scws.dl -C /tmp/scws --strip-components=1 || continue; \
      fi; \
      if [ -x /tmp/scws/configure ]; then \
        ok=1; echo "using release tarball from $u"; break; \
      fi; \
      echo "no configure in $u, bootstrapping autotools"; \
      ( cd /tmp/scws && autoreconf -fi ) || continue; \
      ok=1; break; \
    done; \
    test "$ok" = 1; \
    cd /tmp/scws; \
    ./configure; \
    make -j"$(nproc)"; \
    make install; \
    rm -rf /tmp/scws /tmp/scws.dl

# zhparser tracks master: the project tags releases (v2.1) but the newer-PG
# fixes live on master. Pin a commit sha here if reproducible builds are needed.
ARG ZHPARSER_REF=master

RUN mkdir -p /tmp/zhparser \
    && curl -fsSL "https://github.com/amutu/zhparser/archive/refs/heads/${ZHPARSER_REF}.tar.gz" \
        | tar -xz --strip-components=1 -C /tmp/zhparser \
    && cd /tmp/zhparser \
    && make \
    && make install \
    && rm -rf /tmp/zhparser


FROM pgvector/pgvector:pg${PG_MAJOR}

ARG PG_MAJOR

# zhparser 的 .so / control / 安装脚本。control 的 default_version 随上游变化，
# 所以整个 extension 目录里的 zhparser* 一并带上，避免版本号写死导致
# `CREATE EXTENSION` 找不到脚本。
COPY --from=builder /usr/lib/postgresql/${PG_MAJOR}/lib/zhparser.so /usr/lib/postgresql/${PG_MAJOR}/lib/zhparser.so
COPY --from=builder /usr/share/postgresql/${PG_MAJOR}/extension/zhparser.control /usr/share/postgresql/${PG_MAJOR}/extension/zhparser.control
COPY --from=builder /usr/share/postgresql/${PG_MAJOR}/extension/zhparser--*.sql /usr/share/postgresql/${PG_MAJOR}/extension/

# SCWS 词典与规则 —— 没有它们 zhparser 无法分词（会报找不到词典）。
COPY --from=builder /usr/share/postgresql/${PG_MAJOR}/tsearch_data/dict.utf8.xdb /usr/share/postgresql/${PG_MAJOR}/tsearch_data/dict.utf8.xdb
COPY --from=builder /usr/share/postgresql/${PG_MAJOR}/tsearch_data/rules.utf8.ini /usr/share/postgresql/${PG_MAJOR}/tsearch_data/rules.utf8.ini

# SCWS 运行期共享库 —— zhparser.so 动态链接它，缺了会在 CREATE EXTENSION 时报
# undefined symbol。ldconfig 刷新缓存让动态链接器能找到它。
COPY --from=builder /usr/local/lib/libscws.so /usr/local/lib/libscws.so
COPY --from=builder /usr/local/lib/libscws.so.1 /usr/local/lib/libscws.so.1
RUN ldconfig
