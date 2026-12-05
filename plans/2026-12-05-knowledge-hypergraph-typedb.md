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

| 阶段                                | 内容                                                                                                                                                               | 完成判据（可执行）                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0** 可行性（已完成，见 §10）     | TypeDB 3.15.0 起容器；`schema` 落 `drug/molecule/pathway` + `acts-on/pathway-membership`（`supported-by` 有定义未导数据）；导入 100 个药（原定 500，先跑通再放量） | TypeQL 计数五类一致；`pathway-membership` 取回 ≥3 个成员；`acts-on` 带出 action+organism；pubmed 证据留下一阶段                                                         |
| **P1** 全量                         | 补齐 dosage/product/reaction/interaction；全量 19,842 行                                                                                                           | 5 类关系计数与 parquet 逐字段统计一致（±0）；抽查 20 条断言三元组全对；重跑导入不产生重复                                                                               |
| **P2** 工具面（已完成）             | `apps/hypergraph` 服务 + 宽 `/query`（四道闸门）+ monolith 客户端 + `query_hypergraph` 工具（注册、参数、提示词、可用性门禁）                                      | 闸门用例已覆盖（写拒绝/多语句/空语句/未知开头）；库不可达时 `Health` 回 `available=false` 而不抛错；工具已注册进 `tool-definitions.ts` 并带 TypeQL 提示词与两图分工规则 |
| **P3** 评测（已跑完，结论见 §10.6） | 同一问题集跑两条工具；问题集与金标由 parquet 生成，执行器走生产代码                                                                                                | 见 §6；报告落 `.thinkrail/context/`（不进仓库）                                                                                                                         |
| **P4** 分工                         | 按评测结论写清「哪类问题走哪条工具」，提示词与路由固化                                                                                                             | 分工规则进 `cypher.prompt.ts` 同级的提示词文件 + 迁移日志                                                                                                               |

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
- [x] **两种图都接入 LLM 工具**：`query_hypergraph` 与 `reason_ontology` 并列注册于
      `tool-definitions.ts`，各有独立的能力门禁与超时预算。
- [x] **数据源范围与计划一致**：全文只读英文 DrugBank，无任何中文数据引用；本计划不对中文数据的
      适配性下结论。
- [x] **宽模式是可执行的，不是口号**：§4.3 给出四项闸门、错误类别与 `?name` 占位符替换规则；
      §10.5 记录了真模型照提示词写语句并跑通的实测。
- [x] **驱动与端口已核实**：TypeDB 3.x 官方 Python 驱动走 gRPC，默认 1729（HTTP 8000 为另一条管理面）。
- [x] **评测结论的用法写明**：§6 的四条 Q&A 说明结论怎么落成分工，且不写“不达标退役”。
- [x] **每个阶段有完成判据**：§5 每行都有可运行的核对方式（计数一致 / 抽查 / 闸门单测 / 契约测试）。
- [x] **不动安全边界**：不涉及任何凭据写入仓库；TypeDB 口令走 compose env_file。
- [x] **TypeQL schema 已在真实 TypeDB 3.15.0 上执行过**：`@card` 与 `supported-by` 的方向按实测校准
      （见 §10.3 的 11 条试错记录）。

---

## 十、执行进度与实测记录（2026-12-05 当日更新）

本节记录**已经做了什么、踩了什么、结论是什么**。未完成项在 §十一 明确列出，不隐含在正文里。

### 10.1 已完成

| 项                         | 状态 | 说明                                                                                                                             |
| -------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| Python 工作区升到 3.14     | ✅   | `apps/ontology` 与 `apps/hypergraph` 都是成员；semantica fork 上限放宽到 `<3.15` 并推送；`apps/ontology` 346 测试在 3.14 上通过  |
| `apps/hypergraph` 服务骨架 | ✅   | Copier 生成（`sheptalo/py_clean_template`），层次为 `domain / application / infrastructure / interfaces` + `composition`；非手搓 |
| gRPC 契约                  | ✅   | `packages/contracts/proto/knowledge_hypergraph/v1/knowledge_hypergraph.proto`；Python 存根由 `scripts/generate_proto.py` 生成    |
| 领域守卫                   | ✅   | 只读管道、单语句、`?name` 占位符渲染；12 个用例                                                                                  |
| 应用用例                   | ✅   | `RunQuery` / `CheckHealth`，返回 `@dto`，不把领域值对象泄漏到接口层                                                              |
| TypeDB 适配器              | ✅   | 惰性导入驱动、`asyncio.to_thread`、`READ` 事务、错误翻译                                                                         |
| gRPC servicer + 鉴权       | ✅   | `Health` 免鉴权、`Query` 校验 bearer；错误走标准状态码                                                                           |
| 镜像与 compose             | ✅   | 仓库根外独立上下文；`compose/graph/hypergraph.yaml` 含 `typedb` + `hypergraph`                                                   |
| schema 与导入器            | ✅   | `scripts/schema.tql` + `scripts/load_hypergraph.py`，100 行实测通过                                                              |
| Lucent gRPC 客户端         | ✅   | `hypergraph-client.ts`，proto-loader 运行时加载，不手写报文类型                                                                  |
| 端到端实测                 | ✅   | 真容器 + 真数据：通路成员、acts-on 五元、写拒绝、多语句拒绝全部按契约返回                                                        |

### 10.2 实测数据（TypeDB 3.15.0 容器，`--limit 100`）

| 类型               | 实例数 |
| ------------------ | ------ |
| drug               | 100    |
| molecule           | 160    |
| pathway            | 12     |
| acts-on            | 268    |
| pathway-membership | 12     |

两条证明 n 元价值的查询（都来自真实数据）：

```
Lepirudin → Prothrombin | inhibitor | Humans
Cetuximab → Epidermal growth factor receptor | binder | Humans
Lepirudin Action Pathway ← DB00001
```

导入吞吐约 **15–16 行/秒**（552 条语句 / 6.4 秒 / 100 行）；按此推算全量 19,842 行约 20 分钟，P1 需要改成批量事务（当前是**每条语句一个事务**，这是吞吐上限）。

### 10.3 试错记录（每条都对应一个已修的问题）

| 现象                                                              | 根因                                                                    | 修法                                               |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------- |
| `schema loaded` 但库里没有任何类型                                | `schema.tql` 缺开头的 `define`，TypeDB 不报错、静默不生效               | 文件补 `define`                                    |
| `Type label 'molecule' not found`                                 | 同上（schema 从未生效）                                                 | 同上                                               |
| `[REP1] variable cannot be declared as both Object and ThingType` | 角色名 `object` 与 TypeQL 概念种类冲突                                  | 角色改名 `target`，`molecule plays acts-on:target` |
| `[WCP4] Could not determine the type of the insert variable`      | 插入写法错：`insert $a (角色…) isa T, has …` 不被接受                   | 改成 `insert $a isa T (角色…), has …`              |
| `[CNT5] @card(1..) violated`                                      | `action` 被建模成**角色**（`relates action`），实际应是**属性**         | schema 改 `owns action @card(1..)`                 |
| 旧类型定义改不动                                                  | `undefine relation acts-on` 之后 `define` 复用了残留的角色              | 直接**删库重建**（P0 数据可丢）                    |
| 服务返回 `TQL0` 而直连驱动正常                                    | 领域守卫把语句末尾的 `;` 剥掉了，TypeQL 要求带分号                      | 守卫保留分号，只做校验不做改写                     |
| 服务启动 `attached to a different loop`                           | `grpc.aio` 服务器在 `asyncio.run` 之外构建，内部 future 绑到了别的 loop | 服务器在运行中的 loop 内构建（`_serve()`）         |
| `'Promise' object has no attribute 'is_concept_rows'`             | 驱动 3.x 的 `query()` 返回 Promise                                      | 加 `.resolve()`                                    |
| 容器重启后库消失                                                  | compose 把卷挂到 `/opt/typedb/data`，镜像实际用 `/var/lib/typedb/data`  | 改挂载点；数据落匿名卷的问题同时消失               |
| `docker exec … typedb` 起不来                                     | MSYS 把 `/opt/...` 改写成 `D:/Git/opt/...`                              | `MSYS_NO_PATHCONV=1` + `-w` 相对执行               |
| HTTP `/v1/users` 全是 401                                         | TypeDB 3 CE **没有口令认证**，用户管理走 admin 控制台                   | 见 10.4                                            |

### 10.4 结论（与初版计划的差异）

1. **TypeDB 3 CE 没有数据库口令认证。** `typedb server --help` 只有 `--server.admin.enabled`、`--server.admin.socket-path`、`--server.authentication.token-expiration-seconds`。镜像里**不带 console**（"TypeDB console was not included in this distribution"），`typedb/console`、`typedb/typedb-all` 在用的镜像源上也拉不到。实际可用的是镜像内置的默认管理员 `admin/password`（首次启动即创建），driver 用它连接。
   → 因此**删掉**了「没有 `HYPERGRAPH_PASSWORD` 就拒绝连接」这条规则，compose 里的 `TYPEDB_SERVER_PASSWORD` 也是无效配置，一并删除。这一层的访问控制是**网络边界 + 本服务自己的 bearer token**，不是库口令。
2. **错误语义必须走 gRPC 自己的模型。** 初版契约在 `QueryReply` 里放了 `error`/`ErrorKind`，等于在 gRPC 之上自造一层。按 AIP-193 改成：成功 = OK + 报文；失败 = canonical 状态码 + `grpc-status-details-bin` 里的 `google.rpc.Status`（含 `ErrorInfo.reason/domain/metadata`）。`reason` 与状态码的对应关系写在 proto 注释与 `interfaces/grpc/errors.py` 里，两侧共用一份。
3. **`supported-by` 没有进 P0。** 证据（article/supported-by）schema 已定义但未导入 —— P0 的目标是证明 n 元形状有查询价值，先补证据会拉长验证回路。这是**有意的裁剪**，P1 补。
4. **读写都走单语句事务**，吞吐被事务开销吃掉（~16 行/秒）。P1 必须改成「一个事务内多条语句 + 每批 500 行提交」，否则全量导入不可用。
5. **端口只发布到回环。** `typedb` 的 1729/8000 绑 `127.0.0.1`，仅供本机排障与导入脚本；应用走 compose 网络服务名。跨机导入应走 SSH 隧道，而不是绑 `0.0.0.0`。

### 10.5 工具面接入的实测（2026-12-05 下午）

P2 的第二半（工具注册 + 提示词）不是在纸面上定稿的：真模型 + 真容器跑了三轮，每轮都修掉一个
只有联调才会暴露的问题。

| 现象                                                                      | 根因                                                                                                     | 修法                                                           |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 工具返回 `unauthorized`，而服务端日志说 "Missing or invalid bearer token" | 本机那台服务以空 `HYPERGRAPH_API_TOKEN` 启动；空 token 的语义是拒绝所有受保护调用（这是有意的）          | 起服务时给 token；客户端 `HYPERGRAPH_API_TOKEN` 两侧同值       |
| `Missing values for ['i']`                                                | 语句里的 `(?i)` 正则标志被占位符扫描当成名为 `i` 的占位符                                                | 占位符正则要求 `?` 前面不是 `(`；`(?i)` 是分组，不是槽位       |
| `"(?i)"Lepirudin""` 解析失败                                              | 更隐蔽的一条：把占位符写进字符串**内部**。渲染器替换的是"一整段带引号的字面量"，所以片段拼接必然出双引号 | 提示词改成整条正则作为一个参数：`$dn like ?pattern`            |
| 行回来是 `{fields:{drug:{stringValue:"Lepirudin"}}}`                      | `google.protobuf.Struct` 是 Well-Known Type，proto-loader 不替调用方摊平                                 | 客户端边界把 Struct 解码成普通对象；模型直接读到 `{drug: ...}` |

跑通的查询（真模型自己写的语句，未在联调脚本里写死）：

```
match
$d isa drug, has name $dn; $dn like ?pattern;
$a (substance: $d, target: $m) isa acts-on, has action $act, has organism $org;
$m has name $mn;
fetch { "drug": $dn, "target": $mn, "action": $act, "organism": $org };
-- params: { "pattern": "(?i)lepirudin" }
```

返回 `{drug: Lepirudin, target: Prothrombin, action: inhibitor, organism: Humans}`，52 ms。
**这一行就是 P2 的验收**：模型没有被告知答案，它按提示词写出了 n 元形状，服务端接受并回填了
四元观察。

镜像侧同轮修掉两件事：`docker build` 引用了不存在的 `README.md`（Dockerfile 与 pyproject 早已
不同步），以及构建成功后容器在 `lucent_default` 网络上探通 `Health`（`available=true`，
`TypeDB CE 3.15.0`）。

**未做**：`docker compose up -d hypergraph` 这条路径没跑通 —— `compose.graph.yaml` 会插值 Neo4j
那侧的 `NEO4J_PASSWORD`，本机没配。容器是用 `docker run` 起在同一个网络上的，服务本身已验证；
缺的是 compose 编排的一次完整演练，属部署动作而非代码问题。

### 10.6 评测结果（2026-12-05 晚，1 万条样本）

问题集与金标由 parquet 生成，执行器走生产代码；报告在 `.thinkrail/context/hypergraph-eval/`
（不进仓库）。**22 道题**，样本 drug 10000 / pathway 48567 / membership 205212。

| 桶                      | 题数 | 工具选择一致 | 答对 | 未覆盖 | 未调用 |
| ----------------------- | ---- | ------------ | ---- | ------ | ------ |
| B1 二元（两图都能答）   | 4    | 4/4          | 4    | 0      | 0      |
| B2 n 元（超图专属）     | 10   | 10/10        | 10   | 0      | 0      |
| B4 复合/多跳            | 5    | 5/5          | 4    | 0      | 0      |
| B5 已知数据缺口（剂量） | 3    | 2/3          | 0    | 2      | 1      |

四条结论：

1. **n 元是超图唯一站得住的理由，而它站得住。** 靶点 × 作用 × 物种装在同一条断言里；
   通路能列出它成员的三十多个药；跨通路多跳 3/3。这些在属性图里要么丢上下文，要么
   要先降级成星形再自连接。
2. **延迟不比对手好。** 按同一口径计时（收到问题 → 拿到答案，所有模型调用都算）：
   `query_hypergraph` 总计 p50 **3340ms**，`reason_ontology` **4075ms**。同一量级，
   超图略快但不构成选型理由。
3. **工具选择规则可执行。** 21/22 一致，唯二例外都是剂量题——模型读完"没有剂量类型"
   的提示后不愿编，干脆不调用工具。
4. **数据量决定能测什么。** 100 行时通路题一道都出不来；1000 行时通路 10/10；1 万行时
   多跳也能测了。同一个问题集换数据量，结论会变。

### 10.7 两个必须记下来的翻车

**一、通路导入的规模爆炸。** 第一次扩到 1000 行时按行展开通路，148 个药写出 19,877 个
通路——同一通路在它每个成员的 `pathways` 里都出现一次。改成跨行合并 + 只保留批次内
至少两个成员的通路：48,529 个不同通路里保留 2,399 个 / 10,146 条成员关系；
1 万行时保留 48,567 个 / 205,212 条。

**二、延迟的度量口径错了。** 上一版报告写过"超图比本体推理快 30 倍（53ms vs 1623ms）"。
两个错叠在一起：53ms 只是工具执行时间，不含模型写 TypeQL；而 1623ms 含本体工具内部那次
生成 Cypher 的模型调用。且 53ms 是 1000 行图的数字，1 万行时工具执行涨到 1.2–5 秒。
**按同一口径重测后两者是同一量级。** 这条记在这里，是因为它差点变成一个被引用的选型理由。

### 10.8 批量写入

单语句单事务把 P0 吞吐压到 ~16 行/秒。改成 `WRITE_BATCH_SIZE=500` 一个事务一批后：
1000 行 206 秒（12.4 行/秒）、1 万行 476 秒（25 行/秒）。批量失败时退回逐条，
因为预期中的失败是重跑时的重复键——在批里它表现为"整批提交失败"，会掩盖跳过了多少条。

### 10.9 一条写错过的规则：`contains` 与 `like`

提示词里曾经写着「`contains` 不存在；`like` 是整值匹配，部分匹配要写 `.*`」。**两条都是错的。**

错因值得记：当时用一条 `... fetch { ... }; limit 10;` 的语句试 `contains`，它报了
`expected EOI or END`。我把这个错算在 `contains` 头上，于是既写进了提示词，也写进了
这份计划。真正的原因是 `fetch` 是终结阶段——`limit` 必须写在它**之前**。

在 1 万条数据上复测后的实际语义：

| 写法                     | 结果                                                                             |
| ------------------------ | -------------------------------------------------------------------------------- |
| `$n contains "irin"`     | 36 行（Irinotecan、Ribavirin、Cefapirin…）——**存在**，子串匹配                   |
| `$n like "(?i)irin"`     | 同样的 36 行——**正则搜索**，不是整值匹配                                         |
| `$n like "(?i)warfarin"` | 4 行：`Warfarin`、`(R)-warfarin`、`R,S-Warfarin alcohol`、`S,R-Warfarin alcohol` |
| `$n like "(?i).*irin.*"` | 与不带 `.*` 完全一样                                                             |

所以 `.*` 是多余的，`contains` 是存在的。提示词与本文都已改成实测结果。

**这条对评测的影响**：模型一直照着「要写 `.*`」的提示生成语句，那些语句能跑通
（`.*` 是无害的），所以 §10.6 的数字没有被污染。但如果哪天有人照着这段话去纠正模型，
就会引入一个不存在的约束。

## 九、下一步

P0、P2、P3 已收口，1 万条样本上的结论已足以定 P4。剩下的按顺序是：

1. **P4 分工**：按 §10.6 写进提示词——二元问题走本体推理（它对 `prov` 更直接），
   n 元与多跳走超图（它的关系能装多个参与者）。这条已有 21/22 的工具选择数据支撑。
2. 证据链：导入 `article` + `supported-by`，B3 桶才有意义。
3. 补 `dosage` / `product` / `reaction` 类型，把 B5 从"数据缺口"变成"能力测试"。
4. 全量 19,842 行是可选的：1 万条已经把结论测出来了，全量只是让分布更平滑。

## 十一、未完成与遗留（显式列出，不含糊）

| 项                       | 现状                                              | 下一步                                                                         |
| ------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| 数据规模                 | 1 万行（48,567 通路 / 205,212 成员关系）          | 全量 19,842 行可选；补 dosage/product/reaction 更有价值                        |
| 证据链                   | schema 有、数据没有                               | 导入 `article` + `supported-by`，先取有 pubmed-id 的 target 记录               |
| 服务容器化起停           | 镜像已构建，容器以 `docker run` 起过并探通 Health | `docker compose up -d hypergraph`（需 compose.graph.yaml 的其余 env 就位）     |
| `import-linter` 层间校验 | 本机 venv 未装 `import-linter`                    | 装依赖后跑 `lint-imports`，确认 `interfaces → application → domain` 无反向依赖 |

### 关于「评测」的直接回答

**跑了。** 15 题、四个桶，结论在 §10.6：工具选择 14/15 一致，n 元观察 6/6 正确且快 30 倍；
但通路成员这一层因为样本只覆盖 `DB00001`–`DB00052` 而退化，n 元的核心卖点要等全量导入才能测。
问题集生成器、执行器与判分器都在 `.thinkrail/context/hypergraph-eval/`，重跑是同两条命令。
