# lucent-db

Lucent 的 PostgreSQL 镜像：官方 `pgvector/pgvector:pg19` 基础上编译 zhparser。
三环境 compose 的 `postgres` 服务都用它。

## 构建

```bash
docker build -t lucent-db:19 --build-arg PG_MAJOR=19 docker/postgres
```

`PG_MAJOR` 默认 19，驱动基底 tag、apt 包名与全部安装路径。换主版本只改这一个
构建参数，不必再逐行替换数字。zhparser 从上游 Git 源构建：该 tag 包只含
`configure.ac`，构建时用 autotools 现场生成 `configure`（构建阶段已装
autoconf/automake/libtool）。

## 扩展集

| 扩展       | 来源                  | 必需？ | 用途                                                     |
| ---------- | --------------------- | ------ | -------------------------------------------------------- |
| `pgvector` | 基底镜像自带          | 条件   | `VECTOR_PROVIDER=pgvector` 时的段落向量检索              |
| `pg_trgm`  | PostgreSQL contrib    | 是     | 药品检索 GIN 三元组索引（迁移 `CREATE EXTENSION`）       |
| `zhparser` | 自建编译（SCWS 分词） | 否     | 中文 FTS 配置；应用热路径用 ILIKE/contains，无此扩展可跑 |

`zhparser` 的 `.so` 动态链接 SCWS（`/usr/local/lib/libscws.so`），
词典与规则在 `/usr/share/postgresql/19/tsearch_data/`。

## 普通 / 外部 Postgres

不必绑定 lucent-db 镜像。外部实例只要：

1. **必装** `pg_trgm`（否则含 `gin_trgm_ops` 的迁移会失败）
2. **当** `VECTOR_PROVIDER=pgvector`（默认）时再装 `vector`；若改用
   `milvus` / `qdrant` / `chroma` / `none`，库内可不装 pgvector
3. **可选** `zhparser`——缺省时 admin `/dependencies` 的
   `postgresExtensions` 记为 soft-degrade，药品搜索仍可用

运行时探测见 Nest `PostgresExtensionProbeService`（admin dependencies）。

## 启用扩展

扩展需在每个目标 database 中手动启用：

```sql
\c lucent
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;      -- VECTOR_PROVIDER=pgvector
CREATE EXTENSION IF NOT EXISTS zhparser;   -- 可选
```

## 两个 database：`lucent`（开发）与 `test`（e2e）

同一个实例承载两个库，宿主端口 5432。`lucent` 由 `POSTGRES_DB` 自动创建；
`test` 由 `init-test-db.sql` 在**空卷首次启动**时创建，并装齐 vector / pg_trgm /
zhparser 与 `chinese` 分词配置。

已经存在 `pgdata-dev` 卷的机器不会重跑初始化脚本，需要手工补一次：

```bash
docker exec lucent-postgres-dev psql -U postgres -d lucent -c "CREATE DATABASE test OWNER postgres;"
docker exec lucent-postgres-dev psql -U postgres -d test -c \
  "CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS zhparser;"
cd apps/monolith && pnpm db:migrate:test
```

两库之间没有跨库查询路径，e2e 的 `migrate reset` 只作用于 `test`。

LightRAG 的独立库（不进 Prisma 迁移域）同样需要 pgvector：

```sql
CREATE DATABASE lightrag;
\c lightrag
CREATE EXTENSION IF NOT EXISTS vector;
```

## AGE 已移除

Apache AGE 曾为本项目英文侧 OAG 的图后端。ADR-0022 将图后端改为 Neo4j 后，
AGE 在 2026-10-01 从本镜像、`compose.*.yaml` 与 Lucent 侧元数据中整体移除：

- 不再有 `age.so` / `age.control` / `age--1.7.0.sql`
- 不再有 `shared_preload_libraries=age`（原先的 CMD 已删除，用基底默认）
- 不再有 `lucent_graph` 库；图数据在 Neo4j 里，与 Postgres 完全独立

历史构建配方见 `docs/logs/migration-log/2026-09-19.md`（只读归档）。
