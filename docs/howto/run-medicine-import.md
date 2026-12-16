---
type: how-to
title: 运行药品数据导入
description: 从 `DrugDataBase/` 数据集导入药品知识的完整步骤。
status: stable
generated:
  by: 'team:backend'
  at: '2026-11-25T00:00:00Z'
x-lucent-owner: backend
---

# How-To: 运行药品数据导入

## 前置

- 本地 Docker stack 已运行（`pnpm dev:stack`，需 PostgreSQL 18）
- 数据库已迁移（`pnpm db:migrate`）
- 数据集文件已准备在 `DrugDataBase/` 目录下（V3 去重产物在 `DrugDataBase/derived/v3-dedup/`，
  DrugBank 派生件在 `DrugDataBase/derived/drugbank/`，原始解压件在 `DrugDataBase/raw/drugbank/`）
- `python` 已装 Parquet 依赖：`pip install -r scripts/import/medicine/requirements.txt`
  （只依赖 `pyarrow`）。V3 与 DrugBank 的源都是 Parquet，解析器以子进程默认调用 PATH 上的
  `python`；没装 `pyarrow` 会直接报错退出
- 阅读 `src/modules/medicines/README.md` 了解导入策略与数据语义

## 可用导入命令

```bash
cd Lucent

# 查看 package.json 中的全部 import:* 脚本
pnpm run | grep import:
```

**全部导入**（推荐，一次跑完所有数据源）：

```bash
pnpm import:medicine:all
```

默认顺序：`drugbank-drugs` → `drugbank-links` → `drugbank-targets-all` → `drugbank-targets-active` → `drugbank-target-proteins` → `drugbank-target-genes` → `drugbank-drug-sequences` → `drugbank-structures` → `drugbank-patents` → `drugbank-experimental-properties` → `drugbank-calculated-properties` → `drugbank-pathways` → `drugbank-reactions` → `drugbank-snp-effects` → `drugbank-snp-adverse-effects` → `drugbank-fingerprints` → `drugbank-groups` → `drugbank-classification` → `drugbank-synonyms` → `drugbank-external-identifiers` → `drugbank-dosages` → `drugbank-manufacturers` → `drugbank-packagers` → `drugbank-products` → `drugbank-drug-interactions` → `cn-v3-leaflets` → `cn-v3-products` → `cn-v3-product-leaflet-links`。

**按数据源分跑**（用 `--command` 指定）：

| 数据源               | 命令                                                                                                                                                                                                                                        | 说明                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 中国药品/说明书/链接 | `--command cn-v3-products` / `cn-v3-leaflets` / `cn-v3-product-leaflet-links`                                                                                                                                                               | V3 去重 Parquet，产品纯目录、正文在说明书表     |
| DrugBank 药品        | `--command drugbank-drugs`                                                                                                                                                                                                                  | 全字段 Parquet 解析，含靶点 XML 动作富化        |
| DrugBank 外部链接    | `--command drugbank-links`                                                                                                                                                                                                                  | drug links.csv                                  |
| DrugBank 靶点        | `--command drugbank-targets-all` / `drugbank-targets-active`                                                                                                                                                                                | all.csv / pharmacologically_active.csv          |
| DrugBank 序列        | `--command drugbank-target-proteins` / `drugbank-target-genes` / `drugbank-drug-sequences`                                                                                                                                                  | FASTA 文件                                      |
| DrugBank 结构描述符  | `--command drugbank-structures`                                                                                                                                                                                                             | structures.sdf                                  |
| DrugBank 专利        | `--command drugbank-patents`                                                                                                                                                                                                                | 按到期日可查                                    |
| DrugBank 属性        | `--command drugbank-experimental-properties` / `drugbank-calculated-properties`                                                                                                                                                             | 键值对，保留来源                                |
| DrugBank 关系表      | `--command drugbank-groups` / `drugbank-classification` / `drugbank-synonyms` / `drugbank-external-identifiers` / `drugbank-dosages` / `drugbank-manufacturers` / `drugbank-packagers` / `drugbank-products` / `drugbank-drug-interactions` | 由 JsonB 提升而来，均对 `drugbank_drugs` 有外键 |
| OnSIDES 不良反应     | `--command onsides-reactions` → `onsides-effects`（或 `pnpm import:onsides:reactions` / `pnpm import:onsides`）                                                                                                                             | 读 CSV 目录；字典必须先跑，事实表对它有外键     |

**OnSIDES 与其它数据源的三处不同**：

- **源是目录不是文件**，`--source` 要指向 `.../v3.1.1/csv`；默认从 `ONSIDES_DATA_DIR`
  （缺省 `DrugDataBase/raw/onsides`）下的 `<版本>/csv` 取。数据不在 git 内。
- **解析器用 DuckDB 直接扫 CSV**，不做 parquet 中间产物，因此 `requirements.txt` 之外
  还需要 `duckdb`。缺它报 `ModuleNotFoundError: No module named 'duckdb'`。
- **产物是聚合结果**：693 万行 label 级配对在解析时按 `(成分 CUI, MedDRA 术语)` 上溯聚合，
  所以 `--limit` 限制的是**源行数**而不是落库行数（`--limit 200` 可能只写出几十个配对，
  因为很多源行会并进同一配对）。

可用命令完整列表见 `import-medicine-knowledge.ts` 的 `COMMANDS` 注册表。

> ⚠️ `--command` 与值之间**必须用空格**（`--command cn-v3-products`）。
> 写成 `--command=cn-v3-products` 不会被 `import-medicine-datasets.ts` 识别，
> 它会当成普通透传参数丢给下游：参数被静默忽略，**命令回落成默认的 `all`**，
> 于是整轮全量导入开始跑而你以为是单表——那一步能真写出数据，所以不会报错。

**可选参数**：

- `--source <path>` — 覆盖默认数据文件路径
- `--limit <n>` — 只导入前 N 条（冒烟测试用）
- `--batch-size <n>` — 每批 upsert 行数，默认 100

### Python 解释器：`PYTHON_BIN`

解析器是 Python 程序，依赖 `pyarrow`（`drugbank_fingerprints.py` 还需要 RDKit）。
PATH 上的 `python` 未必装了它们，用 `PYTHON_BIN` 指向真正带依赖的解释器：

```powershell
$env:PYTHON_BIN = "D:\25080\Documents\VSCodeProject\Lumos\DrugDataBase\.venv312\Scripts\python.exe"
pnpm import:medicine:all -- --command drugbank-synonyms --limit 100
```

不设置时回落到 `python`；缺依赖的表现是 `ModuleNotFoundError: No module named 'pyarrow'`
后接 `Parser exited with code 1`——不是数据问题，换解释器即可。

### 数据集位置：`DRUG_DATA_ROOT`

导入脚本默认按 `<workspace>/{Lucent,DrugDataBase}` 平铺布局解析数据目录
（仓库根三级上跳）。**数据集不放在仓库旁边时用 `DRUG_DATA_ROOT` 指向它**：

```powershell
$env:DRUG_DATA_ROOT = "D:\datasets\DrugDataBase"
pnpm import:medicine:all -- --command drugbank-synonyms --limit 100
```

不要改脚本里的路径表达式来适配本机布局——那会让所有导入在别人的机器上失效。
（这个默认值曾在 2026-11-17 单体迁入 `apps/monolith` 后算错两级，症状是
`ENOENT: no such file or directory ... apps/DrugDataBase`。）

### 指纹导入的可选 ID 白名单：`DRUGBANK_ONLY_IDS`

`drugbank-fingerprints` 的可选参数 `--only-ids` 接受一个换行分隔的 DrugBank ID 文件，
只对其中已入库的药算指纹。**全量导入不需要设置它**：缺省时不限制，SDF 里每个
`DATABASE_ID` 都会处理（已核验 SDF 的 14,622 个 ID 全部存在于 `drugbank_drugs`，
不会触发外键）。

需要分批补算时：

```powershell
# 只给已入库但还没有指纹的药算指纹（避免整份 SDF 重扫）
psql -h 127.0.0.1 -p 5432 -U postgres -d lucent -t -A -c `
  "SELECT drugbank_id FROM drugbank_drugs d WHERE NOT EXISTS (SELECT 1 FROM drugbank_fingerprints f WHERE f.drugbank_id=d.drugbank_id)" `
  | Set-Content $env:TEMP\missing-ids.txt
$env:DRUGBANK_ONLY_IDS = "$env:TEMP\missing-ids.txt"
pnpm import:medicine:all -- --command drugbank-fingerprints
```

未设置的环境变量会被替换成空串（而不是字面量 `${DRUGBANK_ONLY_IDS}`），解析器把空串
当作"未提供"。

## 验证

```bash
# 检查导入行数（dev 库）
psql -h 127.0.0.1 -p 5432 -U postgres -d lucent -c \
  "SELECT 'cn_products' AS t, count(*) FROM cn_medicine_products
   UNION ALL SELECT 'cn_leaflets', count(*) FROM cn_medicine_leaflets
   UNION ALL SELECT 'cn_links', count(*) FROM cn_medicine_product_leaflet_links
   UNION ALL SELECT 'drugbank', count(*) FROM drugbank_drugs
   UNION ALL SELECT 'drugbank_targets', count(*) FROM drugbank_targets
   UNION ALL SELECT 'drugbank_structures', count(*) FROM drugbank_structures
   UNION ALL SELECT 'db_groups', count(*) FROM drugbank_groups
   UNION ALL SELECT 'db_classifications', count(*) FROM drugbank_classifications
   UNION ALL SELECT 'db_synonyms', count(*) FROM drugbank_synonyms
   UNION ALL SELECT 'db_external_ids', count(*) FROM drugbank_external_identifiers
   UNION ALL SELECT 'db_dosages', count(*) FROM drugbank_dosages
   UNION ALL SELECT 'db_manufacturers', count(*) FROM drugbank_manufacturers
   UNION ALL SELECT 'db_packagers', count(*) FROM drugbank_packagers
   UNION ALL SELECT 'db_products', count(*) FROM drugbank_products
   UNION ALL SELECT 'db_interactions', count(*) FROM drugbank_drug_interactions;"
```

### 行数必须与源文件对账

**不要只看脚本输出的 `importedRowCount`** —— 它由写入侧自己累加，写入丢了行它也照样
报"完成"。每个源都要和源文件行数比一次：

```bash
# 源文件行数（示例）
python -c "import pyarrow.parquet as pq; print(pq.ParquetFile('路径.parquet').metadata.num_rows)"
```

对账口径（2026-10-27 全量实测，dev 库）：

| 表                              | 行数                                        |
| ------------------------------- | ------------------------------------------- |
| `drugbank_drugs`                | 19,842                                      |
| `drugbank_external_links`       | 19,842                                      |
| `drugbank_targets`              | 6,565（all.csv 5,096 + 活跃 1,469）         |
| `drugbank_drug_targets`         | 34,441（按 `relation_kind` 分两套）         |
| `drugbank_target_sequences`     | 9,822（蛋白 5,096 + 基因 4,726）            |
| `drugbank_drug_sequences`       | 615                                         |
| `drugbank_structures`           | 14,622（= SDF 记录数）                      |
| `drugbank_fingerprints`         | 14,615（SDF 14,623 中 8 条 RDKit 解析失败） |
| `drugbank_patents`              | 13,391                                      |
| `drugbank_properties`           | 328,025（实验 7,244 + 计算 320,782）        |
| `drugbank_groups`               | 23,864                                      |
| `drugbank_classifications`      | 11,195                                      |
| `drugbank_synonyms`             | 52,154                                      |
| `drugbank_external_identifiers` | 95,541                                      |
| `drugbank_dosages`              | 99,609                                      |
| `drugbank_manufacturers`        | 5,971                                       |
| `drugbank_packagers`            | 20,499                                      |
| `drugbank_products`             | 468,460                                     |
| `drugbank_drug_interactions`    | 2,911,156                                   |

中文侧：`cn_medicine_leaflets` = 21,142 · `cn_medicine_products` = 63,889 ·
`cn_medicine_product_leaflet_links` = 63,889。

**两张表的行数会少于源行数，且这是正确的**：`dosages` 跳过 form/route/strength 全空的行；
`products` 合并全字段完全相同的重复行。判断依据是「同一药品下，库内行数是否等于源数据按
**身份键**去重后的数量」——不是直接和源数组长度比。`products` 的身份键必须覆盖全部稳定
属性，早期只按 `(name, labeller, ndc-product-code)` 建身份，把没有 NDC 的 EU 产品并按
EMA 编号合并，丢了 37,059 行（`Refludan` 20 mg 与 50 mg 变一条）。

若目标表少于源文件，先查 `drug_source_imports` 里该批次的 `status`：

```sql
SELECT source_key, status, raw_row_count, imported_row_count, note
FROM drug_source_imports ORDER BY created_at DESC LIMIT 10;
```

- `status = 'failed'` 且 `note` 有错误文本，但进程仍退出 0 —— 说明**异常在流读取收尾处
  被吞掉**，该批次缺的是**最后一批（不足 `batchSize` 的余数）**。
  `raw_row_count = 0` 是同一个症状的指纹：它由读取侧返回后赋值，抛错时赋值语句还没执行。
- 这个缺陷已在 `scripts/shared/db-upsert.ts` 修掉（改为在 `data` 事件上手工切行，
  不再用 `readline` 的异步迭代器），并由 `scripts/shared/db-upsert.spec.ts` 钉住。
  历史上它稳定丢掉 `product_leaflet_links` 的末尾 89 行（63,889 → 63,800），
  而同样 63,889 行的 `products` 因每批耗时不同未触发。

**按 `--limit` 分片试跑时，只对自包含的表有效。** `cn-v3-product-leaflet-links` 与
DrugBank 的靶点/交互表有外键，前 N 条引用的实体可能落在 N 条之外，会直接报
外键冲突——这类表要么全量跑，要么先按依赖顺序把被引用表导全。

## 导入后建立检索索引

中文散文（说明书字段 / 医学问答）的检索索引由 LightRAG sidecar 承担，先起
sidecar 再灌：

```bash
# 1. 起 sidecar（dev 放在 profile 里，默认不启动）
docker compose -f compose.dev.yaml --profile lightrag up -d lightrag

# 2. 把 chunk 表推进 LightRAG（含中文说明书字段级切分）
pnpm import:lightrag --workspace=leaflet

# 3. 医学问答语料（先写 chunk 表，再灌）
node scripts/import/medicine/import-medical-qa.ts --filter
pnpm import:lightrag --workspace=qa
```

`--reset` 按稳定 doc id 清空该 workspace 后再灌（幂等）；`--dry-run` 只打印
首个 doc id。灌入的 doc id 段序是跨进程契约（查询侧靠它反解溯源），详见
`src/modules/assistant/README.md`。

### 按说明书灌入（可断点续传）

上面那条走 **chunk 表**，一份说明书被拆成几十个独立文档，中断后无法回答
"哪份说明书写完了"。需要按说明书为单位、能中断续跑时用另一条：

```bash
# 一份说明书 = 一个文档（file_source = leaflet:<leafletId>）
pnpm import:lightrag:leaflets --from-file=targets.tsv --batch=4

pnpm import:lightrag:leaflets --status       # 只看进度
pnpm import:lightrag:leaflets --resume-only  # 只等已提交的跑完，不提交新的
pnpm import:lightrag:leaflets --force        # 忽略完成状态强制重灌
```

**断点续传的三层依据**（从可信到最快）：

1. **服务端 `doc_status`（事实源）**：`/documents/paginated` 按 `file_path` 取文档状态，
   `processed` 才算完成。它在 Postgres 里，重启容器不丢；
2. **本地账本 JSONL（快照）**：默认 `scripts/import/medicine/.lightrag-leaflet-ledger.jsonl`，
   每份完成即追加一行。作用只是中断后不必全量拉服务端；
3. **`--force`**：显式忽略以上两者。

账本与①冲突时**以①为准**——实测把账本改名后重跑，10 份仍被正确识别为已完成。
同 `file_source` 重复提交时 LightRAG 返回 **409**，脚本把它当"已完成"而非错误，
这正是续传能安全重跑的原因。

> ⚠️ **`EMBEDDING_DIM` 与 `EMBEDDING_SEND_DIM` 是两个变量。** 前者声明"期望几维"，
> 后者决定"要不要把期望告诉 API"。只设前者时，`text-embedding-v4` 会按自己的
> 默认 1024 维返回，而 LightRAG 已按 768 建表，写库时报
> `Embedding dimension mismatch detected: total elements (10240) cannot be evenly
divided by expected dimension (768)`，整批文档标 failed。启动日志里搜索
> `Send embedding dimension:` 可提前确认——必须是 `True`。
>
> ⚠️ **prompt profile 改动后必须重建容器**才会生效（启动时读取），
> 改文件不重启 = 静默沿用旧 prompt。

英文侧（DrugBank 叙事字段）走 Lucent 自己的段落向量（`VECTOR_PROVIDER`，默认
pgvector；可换 milvus/qdrant/chroma），与 LightRAG 的 `LIGHTRAG_VECTOR_STORAGE`
无关。灌数脚本与运行时共用 `createLucentVectorStore`。
两阶段，**默认只跑第一阶段，必须显式加 `--embed` 才灌向量**：

```bash
# 阶段 1：chunk（默认行为，写 drugbank_passage_chunks）
node scripts/import/medicine/rebuild-drugbank-rag-index.ts

# 阶段 2：embed（写 drugbank_passage_embeddings）
node scripts/import/medicine/rebuild-drugbank-rag-index.ts --embed

# 已有 chunk、只想补向量
node scripts/import/medicine/rebuild-drugbank-rag-index.ts --skip-rebuild --embed

# 试跑：--dry-run 只数 chunk；--limit N 只取前 N 药
```

⚠️ 三个前置条件，缺一个都跑不通：

1. **`vector` 扩展必须已装在该库上**（`CREATE EXTENSION IF NOT EXISTS vector`）。
   与 LightRAG 用的 `lightrag` 库各自独立装。
2. **`AI_EMBEDDING_*` 四个变量都要有值**，包括 `AI_EMBEDDING_DIMENSION`。
   `.env.development` 里这几个键**存在但为空**，而 `loadEnvironment` 用
   `override: true`，空值会覆盖外部注入的环境变量——本地导入必须写进
   `.env.development.local`（该文件已 gitignore）。
3. **`--embed-batch-size` 不要超过 provider 上限**（`text-embedding-v4` 是 10）。
   默认值已改为 10；超限会被拒：
   `400 ... batch size is invalid, it should not be larger than 10.`

> **维度必须显式投递**：`AI_EMBEDDING_DIMENSION` 不只是"声明期望维度"，它会被
> 透传给 embeddings 客户端。`text-embedding-v4` 支持 64–2048 动态降维，
> **不传 `dimensions` 时默认返回 1024**，与运行时的 768 不一致会导致向量不可达。
> 生产实测：`vector(768)` + HNSW 索引，48,475 chunks / 48,475 embeddings。

> **对账口径**：`drugbank_passage_embeddings.id` 是 `PGVectorStore` 自生成的随机
> uuid，与 `drugbank_passage_chunks.id` 是**两个不同的 id 域**。真正的关联键是
> `cmetadata->>'chunkId'`。用 `embeddings.id = chunks.id` join 会得到"全是孤儿"
> 的假象。

> `rebuild-leaflet-index.ts` 现在**只重建 chunk 表**（`medicine_leaflet_chunks`），
> 那是 LightRAG 灌入的事实源；它不再建 `leaflet_embeddings`，该表及其调用已随
> LightRAG 落地删除。同理 `import-medical-qa.ts` 只保留 `--filter` 阶段。

## 注意事项

- DrugBank 药品的源是 `DrugDataBase/derived/drugbank/drugbank_drugs.parquet`（约 125 MB，
  zstd）。它由 `raw/drugbank/full database.xml`（约 1.8 GB）一次性转换而来，导出侧按
  「父元素必须是 `<drugbank>`」判定真药；`full database.xml` 已不再被导入读取
- 导入脚本的 env 文件解析顺序与运行时一致：`.env.<NODE_ENV>.local` → `.env.<NODE_ENV>`
- 如导入中断，重跑脚本即可（upsert 语义，不会产生重复行）
- 导入后行数与时间戳以导入脚本输出为准；`docs/archive/01-reference/contracts/data-sources.md` 为只进不出的归档快照，
  不再随导入更新
