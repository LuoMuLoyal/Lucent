---
title: 知识超图谱（TypeDB）作为并存新能力的执行计划
status: draft
owner: backend
---

# 知识超图谱（TypeDB）执行计划

> 2026-12-05 起草；同日第一轮修订：**放开宽模式**（模型直接写 TypeQL，不设 intent 窄面）、
> **只做英文药**（不引入中文数据与中英映射）、**删除「不达标退役」**（评测结论用于分工，不用来砍功能）。
>
> 目标：在**不动机现有本体图谱**的前提下，用 **TypeDB 3.x** 新增一份**药品知识超图谱**，与现有
> Neo4j 本体图谱**并存**，两者都以 LLM 工具的形式接入 assistant，然后用同一套问题集做评测，
> 用数据决定**哪种问题该交给哪条工具**。
>
> **两条前置定义（本计划的立足点，越界即错）**
>
> 1. **现有的 `apps/ontology` 是本体图谱，不是普通知识图谱。** 它用本体定义派生 SHACL 形状、
>    用 RDF/Turtle 导出、用 pyshacl 校验、用 Cypher 规则做推理。这些是**本体那一侧的方法**。
> 2. **知识超图谱不继承上述任何一条。** 它不用 SHACL、不写 OWL/RDFS、不导出 Turtle、不做
>    RDF 推理；它的约束来自 TypeDB 的**类型系统与角色基数**，它的查询语言是 TypeQL，
>    它的多元关系靠**关系本身**表达而不是把关系降级成节点。

---

## 0. 决策摘要

| 项       | 决定                                                                         | 理由                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 引擎     | **TypeDB 3.15.0 CE**（MPL 2.0，单机）                                        | 唯一在生产可用度上站得住的**原生 n 元**引擎；CE 单机与现有 Neo4j 单容器部署形态一致                                                               |
| 驱动     | **`typedb-driver`（Python / gRPC）**，默认端口 **1729**                      | 3.x 的官方 Python 驱动走 gRPC（HTTP2 双向流）；HTTP 端口 8000 是另一条管理面，本服务不用                                                          |
| 形态     | **新增 `apps/hypergraph` 服务**，不改 `apps/ontology`                        | 两个图的语言（TypeQL vs Cypher）、约束（角色基数 vs SHACL）、依赖（`typedb-driver` vs `neo4j`）都不同；合成一个服务会让本体那侧的规则渗到超图这侧 |
| 数据源   | **只用英文 DrugBank**                                                        | 范围决定：不引入中文数据与中英映射；未做过中文数据的适配性评估，本计划不记录相关结论                                                              |
| 工具形态 | **宽**：模型直接写 TypeQL，服务端做只读闸门 + 单语句 + 超时 + 结构化错误回喂 | 与现有 Cypher 工具同构，提示词与重试回路可复用；不先做 intent 窄面                                                                                |
| 评测     | 同一问题集跑两条工具，分四桶比较                                             | 结论用于**分工**（哪类问题路由给哪条工具）与是否继续扩展，不作为退役依据                                                                          |

**明确不做**：不迁移/不停用 Neo4j；不在超图上做 SHACL 校验；不用 RDF 三元组表达超边；不引入
中文药品数据；不引入 TypeDB Enterprise/Cloud；不碰 `apps/ontology` 的对外契约。

---

## 一、为什么是“并存”而不是替换

调研结论是本项目**没有**必须换引擎的事实压力：那 175 组平行边是「同一对端点、同一关系
类型、`prov` 不同」——即**一个 2 元断言的多份证据**（见 `scripts/load_graph_neo4j.py` 的说明），
换成超图它们仍然是 arity=2 的超边。

但英文 DrugBank 里确实存在**源生的多元结构**，现在被摊平成二元边而丢了上下文：

| 源字段                                                               | 真实的元数                                     | 现在 Neo4j 里变成                                                    |
| -------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------- |
| `targets[].actions` + `organism` + `references.articles[].pubmed-id` | 药 × 靶点 × 作用 × 物种 × 文献 = **5 元**      | `ACTS_ON` 边 + 物种/作用挤进边属性，文献没有位置                     |
| `pathways[].drugs[]`                                                 | 通路 × N 个药 = **N 元**                       | 只能建成 `(药)-[:IN_PATHWAY]->(通路)` 的星形，通路作为一员的语义丢了 |
| `dosages[]` (form/route/strength)                                    | 药 × 给药途径 × 剂型 × 剂量 = **4 元**         | 挤成节点属性或边属性                                                 |
| `products[]` (labeller/dates/form)                                   | 药 × 产品 × 厂商 × 上市/退市 × 剂型 = **5 元** | 未进图                                                               |
| `reactions[]` (left/right/enzymes)                                   | 底物 × 产物 × N 个酶 = **N+2 元**              | 未进图                                                               |

**所以引入超图的正当理由是「源里有 n 元、现在丢了」，而不是「超图更时髦」。** 验收因此看的是
n 元问题能不能被答对，而不是图里有没有超边这个概念。

## 二、数据源：英文 DrugBank

### 2.1 口径

`DrugDataBase/derived/drugbank/drugbank_drugs.parquet`：**19,842 行 × 59 列**，多数字段是嵌套
JSON 字符串。已核对的 n 元字段：`targets`、`enzymes`、`carriers`、`transporters`、`pathways`、
`dosages`、`products`、`reactions`、`drug_interactions`、`atc_codes`、`categories`、
`calculated_properties`/`average_mass`。

### 2.2 范围

本计划只用英文 DrugBank，不读中文数据、不做中英映射。这是范围决定，不是对中文数据适配性的
结论——本项目尚未做过这项评估，因此这里不记录任何相关判断。

## 三、知识超图谱的数据模型（超图最佳实践）

### 3.1 六条硬规则（与本体一侧的区别写在注释里）

1. **关系是一等公民，不降级成节点。** 属性图习惯的 reification（`(:Assertion)-[:SUBJECT]->(:Drug)`）
   在这里是反模式：TypeDB 的 `relation` 本身就是带具名角色的超边。
2. **角色即槽位，基数即约束。** 该有几个参与者由 `relates x @card(…)` 表达。这是**本轮唯一的
   约束机制** —— 不用 SHACL，也不生成任何 `sh:` 形状。
3. **观测值挂在关系上，不挂在实体上。** `organism`、`strength`、`severity` 是“这次观测”的属性，
   实体只留稳定身份（`drugbank_id`、`uniprot`/`BE` id、`smpdb-id`、`pubmed-id`）。
4. **证据用“关系作为参与者”。** TypeDB 允许 relation 扮演角色，所以
   `supported-by(assertion, source)` 里的 `assertion` 就是那条 `acts-on` / `interaction` 实例本体，
   不需要为证据再建一层节点。
5. **层级来自类型继承，不来自本体推理。** `sub` 表达 ATC 层级与药类层级；不写 `rdfs:subClassOf`、
   不做 OWL 推理。
6. **只读 + 单写者。** 图谱由导入器一次性写入（`scripts/load_hypergraph.py`），服务端只开
   **read 事务**（服务端侧闸门，不是应用层关键词扫描）。

### 3.2 类型骨架（P0 只落 3 个关系，P1 补齐）

```typeql
# 属性即值（不是实体）；可多值的用 @card(0..) 放行
# 仅列主要项，完整声明随 schema 文件落盘
attribute drugbank-id, value string;
attribute name, value string;
attribute cas-number, value string;
attribute groups, value string;
attribute mass, value double;
attribute molecule-id, value string;
attribute smpdb-id, value string;
attribute category, value string;
attribute pubmed-id, value string;
attribute citation, value string;
attribute ndc-code, value string;
attribute product-name, value string;
attribute organism, value string;
attribute action, value string;
attribute route, value string;
attribute form, value string;
attribute strength, value string;
attribute labeller, value string;
attribute started, value string;
attribute ended, value string;
attribute sequence, value string;
attribute severity, value string;
attribute description, value string;

# 身份稳定的实体
entity drug,     owns drugbank-id @key, owns name @card(0..1), owns cas-number @card(0..1),
                 owns groups @card(0..), owns mass @card(0..1),
                 plays interaction:interactor, plays acts-on:substance,
                 plays pathway-membership:member, plays dosage:subject,
                 plays product-realisation:subject, plays reaction:substrate, plays reaction:product;
entity molecule, owns molecule-id @key, owns name,          # 靶点/酶/载体/转运体（BE id 或 UniProt）
                 plays acts-on:object, plays reaction:catalyst;
entity pathway,  owns smpdb-id @key, owns name @card(0..1), owns category @card(0..1),
                 plays pathway-membership:pathway;
entity article,  owns pubmed-id @key, owns citation @card(0..1),
                 plays supported-by:source;
entity product,  owns ndc-code @key, owns product-name @card(0..1),
                 plays product-realisation:object;

# 超边本体
relation acts-on,            relates substance @card(1), relates object @card(1),
                             relates action @card(1..), owns organism @card(0..1);
relation pathway-membership, relates pathway @card(1), relates member @card(1..);   # N 元
relation dosage,             relates subject @card(1), owns route, owns form, owns strength;
relation product-realisation,relates subject @card(1), relates object @card(1),
                             owns labeller @card(0..1), owns started @card(0..1), owns ended @card(0..1);
relation reaction,           relates substrate @card(1), relates product @card(1),
                             relates catalyst @card(0..), owns sequence @card(0..1);
relation interaction,        relates interactor @card(2..), owns severity @card(0..1), owns description @card(0..1);

# 证据：以“断言关系”为参与者，不 reify
relation supported-by,       relates assertion, relates source @card(1..);
```

要点：

- `interaction` 保持 `@card(2..)`：DrugBank 的相互作用本质是二元，**不要为了“看起来像超图”硬凑第三元**。
- 平行断言直接允许多个 relation 实例（TypeDB 天然支持），正好承接那 175 组“同端点不同证据”。
- `supported-by` 的 `relates assertion` 不写 `@card` 默认 0..1；P1 实测后若出现“一条证据支撑多条断言”
  再放宽。

### 3.3 明确不做的建模

| 不做                                        | 为什么                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| SHACL 形状、`sh:datatype`、`sh:targetClass` | 那是本体图谱的校验手段；超图的约束是角色基数 + 类型                    |
| OWL/RDFS 类与推理、Turtle 导出              | 同上；层级用 `sub`                                                     |
| 把每条边做成 `Assertion` 实体               | 属性图 reification，等于放弃超图的意义                                 |
| 把 `prov` 哈希链塞进 TypeDB                 | 现有审计链在 Postgres 且与图库解耦，超图只需要 `supported-by` 指向证据 |

## 四、工程落地

### 4.1 新增成员 `apps/hypergraph`

- `pyproject.toml`：`fastapi`、`uvicorn`、`pydantic-settings`、`typedb-driver>=3.15`；加进根
  `[tool.uv.workspace] members`。
- 端口：TypeDB 服务端 **gRPC 1729**（容器内网，不对外发布）；本服务 **1730** 对 monolith 开放。
- 路由只有两条：
  - `GET /health` —— 开一次 read 事务探测，报库名与协议可用性
  - `POST /query` —— 执行模型给的 TypeQL（见 4.3）
- Dockerfile 从仓库根取上下文（与 `apps/ontology` 同一修法），`docker build -f apps/hypergraph/Dockerfile .`
- Compose 新增 `hypergraph` 服务 + TypeDB 服务，各自 volume；口令走 env_file，不入库。

### 4.2 导入器 `apps/hypergraph/scripts/load_hypergraph.py`

- 读 `DrugDataBase/derived/drugbank/drugbank_drugs.parquet`；`--limit` 支持小样本先行。
- 两阶段：`schema`（幂等 `define`）→ `data`（分批 `insert`，每批 500 个药，单写事务）。
- 计数自检（与现有 `verify_load` 同风格）：drugs / molecules / pathways / acts-on /
  pathway-membership 的数量与 parquet 里逐字段统计一致；抽 20 条断言核对
  `actions`、`organism`、`articles` 三元组是否都落到关系与证据上。
- 导入可重入：重跑不产生重复实体（`@key` 保证），关系实例按源行去重键跳过。

### 4.3 宽模式的 `/query`（模型直接写 TypeQL）

请求体就两样：语句与参数。

```jsonc
{
  "typeql": "match $d isa drug, has name $n; $n == ?drug; $a (substance: $d, object: $m) isa acts-on, has action ?action; ...",
  "params": { "drug": "Warfarin", "action": "inhibitor" },
  "limit": 100,
}
```

**为什么带 `params` 而不是让模型内联字面量**：TypeQL 没有 Cypher 那样的 `$param` 绑定，值只能
内联进语句；让模型自己拼字符串就要靠它正确转义，而药名里有撇号、连字符这类字符。所以约定
`?name` 形式的占位符，由服务端在**校验类型后**替换，模型不必碰转义。

四道闸门（与现有 Cypher 端点同构）：

1. **只读**：只接受以 `match` 起头的管道（可链 `reduce` / `fetch` / `sort` / `limit` / `group`）；
   `insert` / `delete` / `update` / `define` / `undefine` 一律拒绝 → `not_read_only`。
2. **单语句**：多条以分号分隔的独立查询拒绝 → `multiple_statements`。
3. **超时**：read 事务带超时，服务端取消 → `timeout`。
4. **只读事务**：驱动层开 `read` 事务，服务端兜底（即使语句形状被绕过也写不进去）。

错误类别沿用现有侧车的判据形状（`not_read_only` / `multiple_statements` / `syntax_error` /
`unsupported_feature` / `timeout` / `internal`），因为 Lucent 的重试回路已按这套分类判断
「能不能回喂模型重写」。

monolith 侧：`tool-definitions.ts` 注册 `query_hypergraph`，参数 `{typeql, params, limit}`；
提示词给 3–5 个 TypeQL few-shot（通路成员、作用+物种+文献、剂型、产品厂商），并写明
「which graph for which question」的分工规则。

## 五、实施顺序与完成判据

| 阶段          | 内容                                                                                                                 | 完成判据（可执行）                                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0** 可行性 | TypeDB 3.15.0 起容器；`schema` 落 `drug/molecule/pathway` + `acts-on/pathway-membership/supported-by`；导入 500 个药 | TypeQL 计数（`match $d isa drug; reduce $n = count;`）三分支与 parquet 子集一致；一条 `pathway-membership` 能取回 ≥3 个成员；一条 `acts-on` 能带出 action+organism+pubmed |
| **P1** 全量   | 补齐 dosage/product/reaction/interaction；全量 19,842 行                                                             | 5 类关系计数与 parquet 逐字段统计一致（±0）；抽查 20 条断言三元组全对；重跑导入不产生重复                                                                                 |
| **P2** 工具面 | `apps/hypergraph` 服务 + 宽 `/query`（四道闸门）+ monolith `query_hypergraph`                                        | 闸门单测各 2 例（放行/拒绝）；写语句被拒且不落库；超时被服务端取消；返回形状含 `records` + `evidence`；`/health` 在 TypeDB 停机时 503 而非 500                            |
| **P3** 评测   | 同一问题集跑两条工具                                                                                                 | 见 §6；报告落 `.thinkrail/context/`（不进仓库）                                                                                                                           |
| **P4** 分工   | 按评测结论写清「哪类问题走哪条工具」，提示词与路由固化                                                               | 分工规则进 `cypher.prompt.ts` 同级的提示词文件 + 迁移日志                                                                                                                 |

## 六、评测设计

**问题集**：40 题，四桶各 10 题，金标来自 parquet（不来自模型输出）。

| 桶                    | 例子                                                                    | 看什么                                        |
| --------------------- | ----------------------------------------------------------------------- | --------------------------------------------- |
| B1 二元（两图都能答） | “华法林和布洛芬有相互作用吗？”                                          | 超图是否在简单问题上退化（延迟、正确率）      |
| B2 n 元专属           | “华法林所在的作用通路有哪些药？” / “华法林对 CYP2C9 的作用、物种与文献” | 超图的核心价值                                |
| B3 证据               | “这条相互作用出自哪篇文献？”                                            | `supported-by` 是否真的可用                   |
| B4 复合/递归          | “与华法林同通路的药里，哪些经 CYP2C9 代谢？”                            | 宽模式下 TypeQL 生成的成功率（多跳 + 多关系） |

**指标**：工具选择准确率、答案正确率、证据覆盖率、TypeQL 生成失败率与重试次数、
p50 延迟、单次 token 成本。

**结论怎么用（Q&A）**：

- B2 若超图没有明显优势 → 先查是建模还是生成的问题（对同一问题手写正确 TypeQL 再跑一遍区分）；
- B1 若超图明显更慢/更差 → 分工规则里把二元问题指向 Neo4j 工具，不删超图能力；
- B4 若生成失败率高 → 加 few-shot 与错误回喂样例，而不是退回 intent 窄面；
- 全部桶都由同一套门槛数字记录（见 §6.1），供下一轮比较，不作退役依据。

### 6.1 记录口径

评测报告固定包含：每桶正确率、工具选择混淆矩阵、生成失败原因分布（按错误类别）、
p50/p95 延迟、每题的证据命中情况。报告留在 `.thinkrail/context/`，只把结论写进计划与迁移日志。

## 七、风险与对策

| 风险                            | 影响                 | 对策                                                                                            |
| ------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------- |
| 模型不熟 TypeQL（宽模式的代价） | 生成失败率高、重试多 | 3–5 个 few-shot + 结构化错误回喂；B4 桶专门量化它；必要时把高频查询沉淀成服务端函数再由模型调用 |
| TypeDB 3.x 无 rules             | 无法照搬现有规则推理 | 超图这侧不做逻辑推理；需要推导时走本体侧工具，分工写进提示词                                    |
| 角色基数设计僵化                | 后续加参与者要迁移   | P0 只钉 3 个关系；`@card` 宁宽不窄，P1 实测后收紧                                               |
| 值只能内联、无参数绑定          | 注入与转义风险       | `?name` 占位符 + 服务端类型校验替换；模型不接触引号转义                                         |
| 175 组平行边                    | 误以为是超图优势     | 已明确它们是证据多元；验收看 B2/B3，不看平行边数量                                              |
| CE 单机                         | 无 HA                | 与现有 Neo4j 单容器一致；HA 需求出现时再评估 Enterprise                                         |

## 八、自检（对本计划本身的检查）

- [x] **没有把本体那侧的规则套到超图上**：§3.3 逐条列出不做的 SHACL / OWL / RDFS / Turtle / 本体推理，
      且 §3.1 每条最佳实践都给出了“与本体一侧的区别”。
- [x] **并存而非替换**：§0 与 §一 明确不动 Neo4j、不改 `apps/ontology` 契约；§4.1 是新增 workspace 成员。
- [x] **两种图都接入 LLM 工具**：§4.3 新增 `query_hypergraph`，与既有 `reason_ontology` 并列注册于
      `tool-definitions.ts`。
- [x] **数据源范围与计划一致**：全文只读英文 DrugBank，无任何中文数据引用；本计划不对中文数据的
      适配性下结论。
- [x] **宽模式是可执行的，不是口号**：§4.3 给出四项闸门、错误类别与 `?name` 占位符替换规则。
- [x] **驱动与端口已核实**：TypeDB 3.x 官方 Python 驱动走 gRPC，默认 1729（HTTP 8000 为另一条管理面）。
- [x] **评测结论的用法写明**：§6 的四条 Q&A 说明结论怎么落成分工，且不写“不达标退役”。
- [x] **每个阶段有完成判据**：§5 每行都有可运行的核对方式（计数一致 / 抽查 / 闸门单测 / 契约测试）。
- [x] **不动安全边界**：不涉及任何凭据写入仓库；TypeDB 口令走 compose env_file。
- [ ] **未做**：TypeQL schema 尚未在真实 TypeDB 上执行过（语法按 3.15.0 文档与发布说明核对）；
      P0 第一件事就是跑通它并对齐 `@card` 与 `supported-by` 的方向。TypeDB 本机资源占用与
      导入吞吐同样留到 P0 实测。

## 九、下一步（本计划批准后立即执行的三件事）

1. `docker compose` 起 TypeDB 3.15.0，跑 `schema` + 500 个药，确认 §5 的 P0 判据。
2. 按实际返回校准 §3.2 的 `@card` 与 `supported-by` 的方向（断言→证据 是多对多还是多对一）。
3. 定稿 40 题问题集，其中 B2/B4 各先写 10 题——没有它们这次引入就没有意义。
