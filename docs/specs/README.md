# Specs — 规格图

规格图（spec graph）的节点是**声明式**文档：描述世界现在是什么样，而不是计划、任务或工作过程。
绝大多数节点不是新写的——它们就是仓库里已有的架构与模块文档，原地加了 `id` / `type` /
`parent` 三个 frontmatter 键，正文一字未动。

## 节点分布

| 位置                                         | 类型                  | 说明                                                        |
| -------------------------------------------- | --------------------- | ----------------------------------------------------------- |
| 本目录 `goal-and-requirements.md`            | `goal-and-requirements` | 图根：Lucent 后端的目标、能力、非目标与原则                 |
| `docs/explanation/architecture.md`           | `architecture-design` | 跨模块心智模型                                              |
| `docs/explanation/contract-generation-and-errors.md` | `architecture-design` | 合同生成与错误回落                                 |
| `docs/explanation/dual-graph-retrieval.md`   | `architecture-design` | 双图谱检索与溯源                                            |
| `docs/reference/context-map.md`              | `architecture-design` | 限界上下文清单与集成契约                                    |
| `docs/reference/adr/NNNN-*.md`               | `architecture-design` | 现行决策。`status: frozen`（已被取代）的 ADR 不是节点       |
| `apps/monolith/src/modules/*/README.md`      | `module-design`       | 模块意图、边界与依赖方向（与代码同址）                      |

`apps/site`、`apps/lumine`、`apps/ontology`、`apps/orchestrator`、`admin` 与 `packages/*` 目前
**没有**节点：它们没有成文到规格水准的意图文档，图画到后端为止。

## 两处需要知道的耦合

- **站点同步会复制节点。** `packages/sync` 把 `docs/**` 与模块 README 原样复制进
  `apps/site/content/docs/lucent/`（gitignored）。副本保留 frontmatter，于是本地跑过
  `pnpm --filter @lucent/site sync:docs` 之后，`spec_validate` 会报重复 `id`。删掉生成目录即可
  恢复；源文档才是节点。
- **`depends-on` 同时服务两个读者。** `docs:verify` 用它做「上游改了就重读本文」提示，值可以是
  文档路径或节点 id；规格图只认 id。写 id 时 `docs:verify` 会先按路径、再按 id 解析。

## 维护

- 边界、契约或决策变了，就在同一次改动里改对应节点；规格与代码漂移之后就不再是事实源。
- 新模块落地时，在它自己的 `README.md` 的 frontmatter 里补 `id: mod-<name>` / `type: module-design`
  / `parent: lucent-architecture`，不要另开一份并行文档。
- 新增决策写新 ADR（编号递增），被取代的旧 ADR 标 `status: frozen` 并从图里退出。
