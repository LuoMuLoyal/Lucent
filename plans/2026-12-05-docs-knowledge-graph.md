---
type: plan
title: 文档知识图谱可视化（Sigma.js + 关键词切分）
status: draft
x-lucent-owner: backend
generated:
  by: 'human:lead'
  at: '2026-12-05T00:00:00Z'
---

# 文档知识图谱可视化执行计划

> 目标：在文档站 `/docs/graph` 提供一页可交互的知识图谱，把 `docs/` 语料（含 archive）的
> 关联结构画出来。渲染层**直接搬 [HKUDS/LightRAG](https://github.com/HKUDS/LightRAG) 的
> `lightrag_webui` 图组件**（Sigma.js + graphology），不自己发明参数。

---

## 0. 决策摘要

| 项           | 决定                                                   | 理由                                                                            |
| ------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| 渲染库       | **sigma 3 + graphology + @react-sigma/\***             | LightRAG 生产环境跑过 7 万节点，参数是调好的；fumadocs 自带 Graph View 没有这些 |
| 数据         | **构建期生成 `graph.json` 并提交**                     | 布局确定性的前提（§4）；diff 能看出关联变化                                     |
| 关联         | **五类结构边 + 关键词余弦边**（§2）                    | 结构边精确，关键词边补出「内容相近但没互链」的关系                              |
| 分词         | **jieba**（`@node-rs/jieba`）+ 英文标识符正则          | 二元组把 `dual-graph-retrieval` 判成孤点，jieba 找回真实关联（§2.2）            |
| 关键词边参数 | **df 带通 3..15% + tf-idf 余弦 + 阈值 0.15 + top-K=3** | 实测 289 条边、每节点 2.5 条、最大度 16（§2.4）                                 |
| 页面         | `/docs/graph`，仅客户端挂载                            | WebGL 在 prerender 阶段不存在（§5）                                             |
| archive      | **进图**，按分区着色区分                               | archive 是决策档案，不是垃圾（§3）                                              |

---

## 1. 现状数据（实测，2026-12-05）

```
docs 语料            235 篇（含 archive 179 篇）
站点页数             528（含模块 README、plans、API 页）
有正文互链的页        77
正文 md 链接边        252
概念层级边           26   (x-luminous-parent / x-lucent-parent)
取代关系边            3   (superseded_by)
依赖边                2   (x-lucent-depends-on)
迁移日志提到模块      31/51 篇有真实 src/modules/xxx 路径
```

结构边加起来不到 300 条，覆盖不到一半节点。**这就是必须有关键词边的理由**——否则图上一半是散点。

---

## 2. 关联怎么建立

### 2.1 结构边（精确，先建）

| 边类型       | 提取自                                                      | 校验               |
| ------------ | ----------------------------------------------------------- | ------------------ |
| `link`       | 正文 `[x](y.md)`                                            | 目标文件存在       |
| `parent`     | `x-lucent-parent` / `x-luminous-parent`                     | 目标路径存在       |
| `supersedes` | `superseded_by`                                             | 目标路径存在       |
| `depends-on` | `x-lucent-depends-on`                                       | 目标路径或 id 命中 |
| `mentions`   | 正文出现 `src/modules/<name>` / `docs/**/*.md` / `ADR-00NN` | 目标真实存在       |

### 2.2 关键词边（补相似度，后建）

对每篇文档切词 → tf-idf 向量 → 余弦相似度 → 阈值 + top-K 取边。

**分词**：中文用 [`@node-rs/jieba`](https://github.com/napi-rs/node-rs/tree/main/packages/jieba)
（jieba-rs 的 N-API 绑定，预编译二进制，无需 node-gyp），英文/代码标识符用正则。

| 语种          | 切法                                 | 输出示例                                          |
| ------------- | ------------------------------------ | ------------------------------------------------- |
| 中文          | jieba `cut(text, true)`（开 HMM）    | `双图谱检索与溯源` → 双 / 图谱 / 检索 / 与 / 溯源 |
| 英文 / 标识符 | `/[A-Za-z][A-Za-z0-9_-]{3,}/` 转小写 | `src/modules/auth`、`openapi.json`                |

两者合并去重，长度 < 2 的词与纯标点丢弃。

**为什么不用 `Intl.Segmenter`**：它对中文只按 Unicode 字符边界切，实际返回单字，不识别
`深度学习` `双图谱` 这类词。多个来源一致确认它不能替代真正的分词器。

**为什么不用二元组**（实测对比，235 篇语料，同样 df 带通与阈值 0.15）：

| 分词方式   | 边数 | `dual-graph-retrieval.md` 的最近邻                            |
| ---------- | ---- | ------------------------------------------------------------- |
| 汉字二元组 | 224  | **无**（全部低于阈值，被判为孤立）                            |
| jieba      | 372  | `goal-and-requirements` (0.191)、`adr-0021-semantica` (0.156) |

二元组把这批文档判成孤点，jieba 找回了真实关联。代价是二元组零依赖；jieba 是一个
预编译原生依赖。**质量差距太大，选 jieba。**

### 2.2b 确定性（两种分词方式都能做到，与分词器无关）

**实测澄清**：文件遍历顺序颠倒时，jieba 与二元组产出的边集哈希**完全一致**
（jieba `f1825205`、二元组 `fe6df122`，正序反序相同）。之前认为「分词器非确定」是错的——
决定幂等性的是流程里的规范化，不是切分方式。

必须做的三件事：

1. 遍历结果按**相对路径字典序**排序后才建向量
2. 词集合遍历时也排序（`[...tokens].sort()`），避免 Set 插入顺序影响浮点求和
3. 边以 `[a,b].sort().join('|')` 规范化，相似度 `toFixed(9)` 后比较

**词典版本风险的控制**：`@node-rs/jieba` 的词典随包版本走，`pnpm-lock.yaml` 已锁定版本，
所以同一 lockfile 下结果稳定。**升级 jieba 会让 `graph.json` 整体变动**——这是可接受的，
因为升级是显式动作，diff 里看得见。

### 2.3 df 带通：这一步决定成败

**问题**：词频最高的词毫无信息量。实测：

| 词        | 文档覆盖率 |
| --------- | ---------- |
| `docs`    | 66%        |
| `pnpm`    | 65%        |
| `service` | 59%        |
| `prisma`  | 56%        |

**处理**：只保留 `3 ≤ df ≤ 15% × N`（N=235 时即 3..35）。下界杀掉偶然词，上界杀掉通用词。

### 2.4 权重与阈值（实测标定，jieba 分词）

权重：`tf-idf = log(1 + tf) × log(N / df)`，相似度为余弦。

**边数随阈值的变化（实测 235 篇语料）**：

| 阈值     | 边数    | 每节点平均 | 孤立节点 | 最大度 |
| -------- | ------- | ---------- | -------- | ------ |
| 0.12     | 762     | 6.5        | 26       | 41     |
| 0.14     | 482     | 4.1        | 40       | 28     |
| **0.15** | **372** | **3.2**    | **49**   | **22** |
| 0.16     | 301     | 2.6        | 58       | 19     |
| 0.18     | 196     | 1.7        | 75       | 14     |
| 0.20     | 134     | 1.1        | 102      | 8      |

0.15 时最大度 22 偏高（`archive/01-reference/contracts/assistant-contract.md`），需要用
top-K 压平。

**top-K 的作用（阈值 0.15）**：

| K      | 边数    | 每节点平均 | 最大度 |
| ------ | ------- | ---------- | ------ |
| 无上限 | 372     | 3.2        | 22     |
| 2      | 226     | 1.9        | 14     |
| **3**  | **289** | **2.5**    | **16** |
| 4      | 316     | 2.7        | 16     |

**选定 `阈值 0.15 + top-K=3`**：289 条边、每节点 2.5 条、最大度 16、孤立 49 个。
孤立节点从 49 涨到 102（阈值 0.20）会让图太碎，降到 26（阈值 0.12）又会让最大度回到 41。

### 2.5 质量验证

关键词边曾是本计划最大的疑虑，实测证明**它们抓住了真实关联**：

| 源节点                                | 最近邻（相似度）                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `explanation/dual-graph-retrieval.md` | `specs/goal-and-requirements.md` (0.191)<br>`adr/0021-semantica-english-side-oag.md` (0.156)    |
| `reference/glossary.md`               | `reference/context-map.md` (0.264)<br>`adr/0024-ddd-bounded-contexts-and-aggregates.md` (0.175) |

Semantica 正是图谱推理那一侧，context-map 与 glossary 同属分类学。**排名是对的。**

### 2.6 边的视觉区分

关键词边必须与结构边**长得不一样**，否则读者分不清「作者写的链接」和「算法猜的相近」：

- 结构边：实线，不透明
- 关键词边：细虚线，透明度随权重

图例里两类分开列。

---

## 3. 颜色与视觉编码

| 分区             | 颜色 |
| ---------------- | ---- |
| `lucent`         | 蓝   |
| `luminous`       | 紫   |
| `archive`        | 灰蓝 |
| `api` / `errors` | 青   |
| `plans`          | 橙   |

- `status: deprecated`（3 个被取代的 ADR + 0007）→ 灰色 + 虚线描边
- 节点半径按度数平方根缩放（`4 → 20px`，§4）

---

## 4. 渲染层从 LightRAG 搬什么

源码：[`lightrag_webui/src/components/graph/`](https://github.com/HKUDS/LightRAG/tree/main/lightrag_webui/src/components/graph)。

**全搬，一个组件都不删。** 删组件意味着维护一份长期分叉，上游改了要手工合并；留着、把后端
调用拦掉，上游改什么都能直接跟。

### 4.1 组件清单（全部保留）

| 文件                              | 职责                           | 改动                 |
| --------------------------------- | ------------------------------ | -------------------- |
| `GraphControl.tsx`                | Sigma 绑定 + FA2 布局 + 边样式 | 数据源边界           |
| `LayoutsControl.tsx`              | 布局切换（6 种）+ 动画开关     | 无                   |
| `Settings.tsx`                    | 设置弹出面板                   | 无                   |
| `PropertiesView.tsx`              | 右侧节点/边详情                | 属性字段映射（§4.3） |
| `GraphLabels.tsx`                 | 标签分级显示 + 标签搜索        | 无（走拦截器）       |
| `GraphSearch.tsx`                 | 节点搜索                       | 无                   |
| `PropertyEditDialog.tsx`          | 编辑属性弹窗                   | 无（走拦截器）       |
| `EditablePropertyRow.tsx`         | 可编辑属性行                   | 无（走拦截器）       |
| `ZoomControl.tsx`                 | 缩放                           | 无                   |
| `FocusOnNode.tsx`                 | 定位节点                       | 无                   |
| `Legend.tsx` / `LegendButton.tsx` | 图例                           | 换颜色表             |
| `FullScreenControl.tsx`           | 全屏                           | 无                   |

配套还需搬：`hooks/useLightragGraph.tsx`、`stores/graph.ts`、`stores/settings.ts`、
`utils/graphColor.ts`、`utils/graphEdgeSafety.ts`，以及被引用的 `components/ui/*` 原语。

### 4.2 后端拦截（唯一的实质改动）

所有后端调用都经 `api/lightrag.ts` 里的单个 `axios.create()` 实例，所以拦截点只有一处：
给该实例挂一个**自定义 adapter**。

```
静态站 adapter
├── GET /graphs               → 读 graph.json，按 max_depth / max_nodes 裁剪
├── GET /graph/label/popular  → 从 graph.json 的 section + labels 去重统计
├── GET /graph/label/search   → 本地子串匹配
├── GET /health               → 返回 { status: 'offline' }
└── 其余一切                   → toast「静态站点无后端」+ reject
```

这样 **12 个组件一行都不用改**。用户点「Expand Node」「Edit」「Health Check」时看到的是一句
toast，而不是白屏或控制台异常。

toast 用 LightRAG 已依赖的 `sonner`，不引新依赖。

### 4.3 属性字段映射

`PropertiesView` 读的是 LightRAG 的实体字段，替换成 OKF 字段：

| LightRAG 字段 | 我们的字段                    |
| ------------- | ----------------------------- |
| `entity_id`   | 节点 id（站点路由）           |
| `entity_type` | `labels[0]`（OKF `type`）     |
| `description` | frontmatter `description`     |
| `source_id`   | 分区 `section`                |
| `file_path`   | 源仓路径（`Lucent/docs/...`） |

编辑类属性保留但不可写——点了走 §4.2 的 toast。

### 4.4 颜色表

`graphColor.ts` 的 `TYPE_SYNONYMS` / `NODE_TYPE_COLORS` 换成 §3 的分区词表。
`Object.create(null)` 的防御保留（零成本）。

**数据形状**（与 LightRAG `/graphs` 返回一致，可直接喂）：

```ts
// graph.json
{
  "generatedAt": "ISO date",
  "nodes": [
    { "id": "lucent/reference/architecture",   // 站点路由，稳定
      "labels": ["architecture-design"],        // okf type
      "section": "lucent",                      // 决定颜色
      "status": "stable",                       // 决定描边
      "properties": { "title": "...", "description": "..." },
      "degree": 12, "size": 9, "x": 0.42, "y": 0.77 }
  ],
  "edges": [
    { "id": "e1", "source": "...", "target": "...",
      "type": "keyword", "weight": 0.17 }
  ]
}
```

### 4.5 确定性

三个必须固定的点，否则每次构建图都不一样，无法判断改动是否生效：

1. 节点与边按路径字典序排，不依赖文件系统遍历顺序
2. 初始坐标用 `hashNodeIdToPosition(id)`
3. FA2 只跑固定迭代数然后停

---

## 5. 静态站点约束

站点 prerender 到 `dist/client/**/index.html`。Sigma 是 WebGL，构建期没有 `canvas`。
`/docs/graph` 必须**仅在客户端挂载**。

**第一步就验证这一点**（`useEffect` 挂载 + 占位骨架，或组件级 dynamic import），不要等页面
写完才发现 build 失败。

---

## 6. 执行顺序

| #   | 步骤                   | 产出                                    | 验证                                    |
| --- | ---------------------- | --------------------------------------- | --------------------------------------- |
| 1   | 验证 client-only 挂载  | 空的 Sigma 容器渲染成功                 | `pnpm --filter @lucent/site build` 通过 |
| 2   | 写 `graph.json` 生成器 | `packages/sync/src/graph.ts`            | 生成物提交；边数与 §2.4 量级一致        |
| 3   | 原样搬入 12 个组件     | `apps/site/src/components/graph/**`     | `tsc` 通过（未接线时页面可空）          |
| 4   | 挂静态 adapter         | `apps/site/src/lib/static-backend.ts`   | 图能显示；点编辑类按钮出 toast          |
| 5   | 换颜色表 + 边样式      | 分区着色 + deprecated 虚线 + 两类边区分 | 目视                                    |
| 6   | 门禁                   | `graph.json` 节点集合 == 语料节点集合   | `pnpm docs:verify`                      |

第 3 步「原样搬入」是刻意的：先让上游代码原封不动编译通过，再在第 4 步用 adapter 接数据。
反过来做（边搬边改）会让「是搬运引入的错还是适配引入的错」无法区分。

`graph.json` 落点：`apps/site/src/content/graph.json`（提交入库，非 gitignore）。

---

## 7. 风险

| 风险                         | 影响       | 处理                                                             |
| ---------------------------- | ---------- | ---------------------------------------------------------------- |
| Sigma 在 prerender 阶段炸    | build 失败 | 第 1 步先验证 client-only                                        |
| 组件依赖面比预期大           | 搬运工作量 | 第 3 步原样搬、只补 `components/ui/*` 原语，不改逻辑             |
| 上游改动需要跟               | 长期维护   | 全搬 + adapter 隔离是为此选的：上游改组件，合并后 adapter 仍有效 |
| 关键词边阈值漂移导致图变稠密 | 可读性下降 | 门禁断言边数上界（如 ≤ 400），超了报警                           |
| jieba 升级导致图整体变动     | diff 噪音  | lockfile 锁定版本；升级是显式动作，diff 里可见                   |
| 依赖体积                     | 站点包变大 | sigma + graphology 约 200KB gzip，记录基线                       |
| 图谱与语料漂移               | 图过期     | 门禁：节点集合必须等于语料集合                                   |

---

## 8. 不在本计划内

- 不做 LLM 实体抽取（LightRAG 的图是 LLM 抽的实体，我们的节点是文件，身份来自路径）
- 不做后端图数据库（Neo4j / TypeDB）
- 不改动 `docs/` 语料；本计划只读
