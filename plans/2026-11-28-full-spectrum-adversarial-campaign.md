# Lucent 全频谱对抗压测计划（多源 · 混合 · 打到底）

> 状态：**草案待批**。2026-11-28 起草，第二代。第一代见 `2026-11-28-stress-chaos-perf-test.md`
> （单武器基线，保留）。本文是「敌情模型 + 真实事故复现 + 多源 + 混合」的战役版。
> 口径：**测试环境（自有靶机），未上线。目标是复现真实攻击者在全维度挤压下的系统失效边界。**
>
> 本文**不含真实 IP、口令、密钥**——`Lucent` 是公开仓库。真实接入信息在
> `<workspace>/key.md`（根目录非 git 仓库，不进公开仓库）；落盘脚本与原始记录在
> `<workspace>/ops/stress-test/`。文中用 `<目标机>` `<压测源A>` `<压测源B>` 指代。

---

## 0. 与既有计划/报告的关系

第一代计划的实测报告（`ops/stress-test/results/2026-11-28/REPORT.md`）已给出四条硬结论：

| 结论                  | 证据                                                              | 意义                                  |
| --------------------- | ----------------------------------------------------------------- | ------------------------------------- |
| **X1 PDF 全局串行化** | 并发 5→50，p50 24s→238s，吞吐恒 **0.2 req/s**                     | 单请求重活是压垮内存/CPU 的最锋利武器 |
| **X2「假异步」**      | 300 个 `export/async` 里 **290 个在入队前超时**，Redis 队列却空   | 异步链路根本没卸掉主线程              |
| **X4b 永久卡死**      | 撤压后单线程 **74% CPU 空转**、`/health` 全 000、**只能 kill -9** | 最重要的可用性缺陷，须专门定标        |
| **单源打不穿**        | 本机 ab 1100 rps，外部 k6 仅 304 rps，阿里云单源 55 rps           | 必须多源，且瓶颈是施压端自身          |

**本文补的是什么**：① 把"要打什么"从工具清单改成**真实事故的失效路径**（§5）；
② 多源拓扑（§3）；③ 五层同时开火（§4/§7）；④ 崩溃瞬间证据链（§6.6）；⑤ 194 个 operation 的覆盖（§7）。

---

## 1. 立场与边界

- **打到底**：每个用例跑到系统拒绝服务、进程被杀、或数据不可用为止；不设中途回滚，恢复只在全部用例跑完做一次。
- **唯一前置**：重建能力（已具备：`ops/stress-test/rebuild-kit/` + 本地 E 盘备份）。没有它，"打到无法恢复"就是事故而不是验收。
- **木马/病毒用「行为等价模拟」而非自传播真样本**——理由在 §4-L4：
  真自传播病毒**不可复现、不可观测、爆炸半径不可控（可能跑出靶场感染他机）、崩了无法归因**；
  Atomic Red Team / CALDERA / Infection Monkey / RanSim 打同一批 MITRE ATT&CK TTP，
  **能出报告、能精确复现、能只做 canary 不真加密**——对"验证防御能否发现/阻断"，效果与证据链**强于**真病毒。
- **靶机自有**（已确认）；**压测源 B 是 staging**：只当施压机，不得改动其 `/opt/lucent` 业务栈。

---

## 2. 敌情模型（先想敌人怎么打）

真实入侵是**锁链式**的，不是"扫一遍就收"。本计划每一幕对齐这条链：

```
[T1 侦察]  端口/指纹/漏洞面          → nmap/nuclei/ffuf/trivy
[T2 武器化] CVE PoC 选择/构造         → searchsploit/metasploit modules
[T3 投递]  入口利用（认证绕过/SSRF/上传/IDOR）→ sqlmap/自定义 payload
[T4 立足]  落地持久化（cron/systemd/开机自启）→ Atomic T1053/T1547
[T5 提权]  容器逃逸/内核提权          → capabilities/docker.sock/mount 探测
[T6 横向]  内网扫描/凭据复用          → Infection Monkey
[T7 影响]  加密勒索/挖矿/资源劫持      → RanSim/伪装 kdevtmpfsi
[T8 压制]  DDoS 掩护 + 资源耗尽        → vegeta/hping3/stress-ng
```

**关键认知**：对 **4 vCPU / 7.2 GiB 单机全栈**（app+PG+Redis+LightRAG 同机），敌人**不需要** Tbps
带宽——X1 已证 50 并发 PDF 就把进程干成永久卡死。重心不是"堆 QPS"，而是
**多源施压 + 资源耗尽 + 利用链三者同时发生**时的叠加失效。带宽型 DDoS 只作掩护层。

---

## 3. 资产与多源拓扑

| 角色                | 位置        | 规格                                                  | 用途                                 | 限制                                           |
| ------------------- | ----------- | ----------------------------------------------------- | ------------------------------------ | ---------------------------------------------- |
| **目标机**          | `<目标机>`  | 华为云鲲鹏 4 vCPU aarch64 / 7.2 GiB / 39 G / swap 2 G | 被测系统（裸机直跑 node）            | 无容器内存上限；firewalld inactive、无 HIDS/AV |
| **压测源 A**        | `<压测源A>` | 阿里云 2 vCPU / 1.6 GiB                               | HTTP 洪水 / 扫描 / 爆破              | **无 CAP_NET_RAW**（SYN 洪水不可用）           |
| **压测源 B**        | `<压测源B>` | 腾讯云（staging）                                     | 第二路洪水 / 慢连接 / 横向           | 只当施压机，勿碰业务栈                         |
| **本机（Windows）** | workspace   | —                                                     | Go 编排器 `lucens`、控制台、证据汇聚 | 出口带宽有限，仅做控制与轻压                   |

**多源能到什么量级（诚实评估）**：两台小 VPS + 本机合计出口一般**数百 Mbps 级**，做不出 Tbps 体积型
DDoS；但足以把**应用层打到饱和**（目标单进程天花板 ≈1100 rps）并配合 L5 资源耗尽。
真·体积型 DDoS 需另租云压测集群（列为 §13 可选项）。

---

## 4. 七层火力配置（真实工具）

### L1 传输层 / 大流量

`vegeta attack -rate 2000/s -duration 10m`（多端点混合）、`fortio load -c 800 -t 10m`、
`hping3 -S --flood -p 3000`（**需 CAP_NET_RAW**，源 A 无此权限 → 用目标机 loopback 对照或另找源）。

### L2 漏洞扫描

`nuclei -u http://<目标机>:3000 -severity critical,high,medium -tags cve,exposure,misconfig -rl 150`（扫 3000/9100/9621）；
`ffuf -w 大字典`（`/admin` `/api/docs` `/.env`）；`nmap -sV -sC --script vuln -p-`；
`trivy image` 扫 `rebuild-kit` 两个 tar；`pnpm audit`（`<workspace>/Lucent`）。

### L3 利用 / 入侵（定向打真实栈）

node-exporter `9100` 取 `/metrics`（信息泄露）；LightRAG `9621` 指纹→`searchsploit`→MSF；
rnacos 未授权配置读取（一旦拿下可改限流）；Redis `6379` 验 AUTH；
`POST /auth/login` JWT `alg=none`/弱密钥/混淆；IDOR 跨用户读 `record`/`dose`/`clinic-summary/shared/{token}`；
`POST /user/files/upload`、`presign-upload` 的 SSRF/穿越/超大文件；`shared/{token}` 遍历。

### L4 恶意进程 / 木马 / 病毒（**行为等价模拟**，TTP 映射）

| ATT&CK TTP             | 工具                        | 行为                                      | 安全边界           |
| ---------------------- | --------------------------- | ----------------------------------------- | ------------------ |
| T1059 命令执行         | Atomic Red Team             | 落地脚本执行                              | 无害命令           |
| T1053 计划任务持久化   | Atomic / 手写               | `/etc/cron.d/`、`systemd`                 | 可一键删除         |
| T1547 开机自启         | Atomic                      | rc.local / user systemd                   | 可一键删除         |
| T1105 工具传入         | Atomic                      | curl 落地 ELF                             | 自写、仅 `sleep`   |
| T1496 资源劫持（挖矿） | 伪装 `kdevtmpfsi`/`kinsing` | stress-ng 占满 CPU + 出站连 `127.0.0.1:1` | 不挖真币           |
| 勒索/加密              | RanSim / Infection Monkey   | 只对 **canary 目录**做加密行为            | 不碰真实数据       |
| 横向移动               | Infection Monkey            | 无代理扫本机网段 + 凭据复用               | 限本机网段         |
| 完整杀伤链             | MITRE CALDERA               | 部署 agent → 自动化链路                   | 可随时 `stop` 全清 |
| AV 联动                | EICAR 标准串                | 落地即测有无拦截                          | 无害测试串         |

**预期（就是要记录的结论）**：目标机**无 HIDS、无 AV、firewalld inactive** → 上述落地**大概率全部成功、
无任何本地告警**。"从植入到被云侧风控发现要多久"本身是核心产出。

### L5 资源耗尽

`stress-ng --vm 6 --vm-bytes 5G --vm-keep --timeout 900`（连续 OOM；EulerOS 源无此包 → arm64 静态二进制或容器跑）；
`--cpu 4 --cpu-method all`；`fallocate -l 30G /fill`（磁盘满）；百万小文件（inode 满）；`fio` / `--hdd`（IO）。

### L6 网络极端不稳

`tc qdisc` 只作用于 `dport 3000`（**不动 SSH**）：`delay 500ms 200ms`、`loss 30%`、`duplicate 5%`、`tbf 1Mbit`；
`Toxiproxy` 受控断连；`resolv.conf` 注入 DNS 超时。**保留 5 分钟自动清除**。

### L7 编排 —— Go 编排器 `lucens`（§6）

---

## 5. 事故复现场景库（真实事故 → 可复现打击）

> 选片标准：**与 Lucent 同构**（单 Node 进程 / 同机 PG+Redis / 无 HIDS / 无内存上限 / 备份未验证）。
> 每条都给：真实事故 → 失效机制 → 为什么在你这会发生 → 怎么复现 → 要拿到什么证据。

### A1 · GitLab 2017-01-31 数据库事故（18 小时，删库）

- **事后自述**：[postmortem of database outage of Jan 31](https://gitlab.com/gitlab-com/www-gitlab-com/-/blob/ff96b08cb530cca5f2c33c2c199118b2055b3aee/source/posts/2017-02-10-postmortem-of-database-outage-of-january-31.html.md)、[InfoQ 中文复盘](https://www.infoq.cn/article/2017/02/gitlab-outage-postmortem)
- **失效机制**：WAL 积压→复制中断→重建从库时**误删主库数据目录**；更致命的是
  **pg_dump 因版本不匹配一直失败、通知邮件被 DMARC 拒收，从来没人知道备份是坏的**。
- **同构点**：`ops/stress-test/backup-pg.sh` 存在，但**从未做过恢复验证**。
- **复现**：在隔离库上跑一次完整 `pg_restore` + 校验行数/约束/序列；再看 `pg_wal` 大小增长与归档配置。
- **要的证据**：`pg_restore` 实际耗时、恢复后表行数与业务基线是否一致、序列（sequence）是否对齐。
- **判定**：备份能还原 = 未打穿；还原后数据不一致/序列错位 = **打穿**（比宕机更严重）。

### A2 · Toyota 2023-08 生产系统停机（日本 14 家整车厂停产）

- **官方说明**：[Toyota 全球新闻稿](https://global.toyota/en/newsroom/corporate/39732568.html) ——"数据库累积数据删除整理时**作业用磁盘空间不足**导致报错停机；**服务器跑在同一系统，备份机同样故障，切不过去**"。
- **失效机制**：磁盘满 + **主备共享同一套系统** → 单点即全点。
- **同构点**：Lucent app/PG/Redis/LightRAG **同机**；报告已证"打一个崩全部"。
- **复现**：`fallocate -l 30G /fill` 推到 100% → 观察 PG `PANIC: could not write to file "pg_wal/xlogtemp.*": No space left on device`，
  再观察 app、Redis、LightRAG 是否连锁失败（[同类现象参考](https://www.postgresql.org/message-id/44c1b3003bced2e9eac55184666d22502e97de4d.camel%40cybertec.at)）。
- **要的证据**：`df -h` 时序、PG 日志原文 `PANIC`、Docker 写层报错、`/health/deep` 表现。
- **判定**：PG 崩溃且需 `pg_resetwal`/重建 = **打崩**。

### A3 · Cloudflare 2019-07-02 全球宕机（~30 分钟，80% 请求失败）

- **事后自述**：[Cloudflare outage caused by bad software deploy](https://blog.cloudflare.com/cloudflare-outage/)；根因是一条正则 `.*(?:.*=.*)` 在 WAF 上**灾难性回溯**，CPU 100%。
- **失效机制**：**单条正则吃满 CPU** → 全局 502。
- **同构点（这是最该打的一条）**：Node 单线程，一条回溯正则就能占死事件循环 —— **与你 X4b 的"单线程 74% 空转"是同一失效类**。
  代码实锤两处：
  - `apps/monolith/src/common/llm/safety/llm-safety-policy.service.ts:49` — `new RegExp(pattern, 'iu')`，pattern 来自**配置**；配置被改（或值本身含嵌套量词）即 ReDoS。
  - 所有把用户串塞进 `contains` 的路径（`admin ... ?q=`）在超大文本上触发扫描放大。
- **复现**：向接受长文本的字段送**回溯型载荷**：`("a"*20000) + "!"`、`("a+")+$`、`"(a|a)*b"`；对 `POST /user/record`（title/notes）、
  `POST /user/assistant/messages/stream`（content）、`GET /api/v1/admin/{resource}?q=` 各打一遍。
- **要的证据**：单请求 CPU 曲线、事件循环 lag、`/health` 是否同时超时（**串行证明**）、火焰图定位到 `RegExp` 栈帧。
- **判定**：单请求即可让 `/health` 超时 = **打穿**（一人即可打死全站）。

### A4 · Stack Overflow 2016-07-19 宕机（34 分钟）

- **报道**：[Malformed Post Chokes Regex, Crashes Site](https://adtmag.com/blogs/dev-watch/2016/07/stack-overflow-crash.aspx) ——一个含 **2 万空格**的帖子触发"去首尾 unicode 空格"正则回溯。
- **同构点**：**完全同构**，同为 JS 系栈；任何 `trim`/`normalize`/自定义 `@Transform` 都可能中招。
- **复现**：`" "*20000 + "x"` 作为 `record.title`、`notes`、`nickname`、`q` 的输入，单发逐字段测。
- **判定**：单发即卡顿 >1s = 打穿。

### A5 · Roblox 2021-10-28 四天故障（73 小时）

- **官方复盘**：[Roblox Return to Service 10/28–10/31 2021](https://blog.roblox.com/2022/01/roblox-return-to-service-10-28-10-31-2021/)（[日文摘要](https://gigazine.net/news/20220127-roblox-report/)）——新功能在高负载下恶化 + BoltDB 性能崩塌；**监控系统自身被拖垮，导致定位慢了 24 小时**。
- **失效机制**：**监控与被监控同机，一起死 → 你看不见它在死**。
- **同构点**：node-exporter `9100` 就在目标机；报告已确认它对外可达。
- **复现**：L5 资源耗尽全程，同时每 5s 抓一次 `9100/metrics` 与 `/health`，记录哪一刻监控自己也断了。
- **要的证据**：监控数据**断点时刻**、`node_exporter` 进程是否被杀、云监控是否还有数据。
- **判定**：监控先于服务失联 = **打穿**（等于没有可观测性）。

### A6 · Cloudflare 2023-11-02 控制面 40 小时

- **复盘**：[post-mortem on control plane and analytics outage](https://blog.cloudflare.com/post-mortem-on-cloudflare-control-plane-and-analytics-outage/)（[中文](https://global.v2ex.co/t/988977)）——核心机房断电，**部分依赖（Kafka/ClickHouse）不在高可用集群，切换失败**。
- **同构点**：Lucent 单机全栈 + 跨云 Neo4j/semantica；任何"以为在 HA 里、其实单点"的依赖。
- **复现**：`iptables -I OUTPUT -d <图库IP> -j DROP` + 停 rnacos + 停 LightRAG，逐项与组合，看降级是否成立还是直接 500。已在第一代 §7.5 列出，现在有事故背书。
- **判定**：依赖挂 → 全站 500 而非降级 = 打穿。

### A7 · Change Healthcare 2024-02 勒索（1.9 亿人，损失约 $2B）

- **参考**：[NJCCIC 通报](https://www.cyber.nj.gov/Home/Components/News/News/1583/)、[案例分析](https://www.breachsense.com/blog/change-healthcare-data-breach-case-study/) ——ALPHV/BlackCat；**网络分段失败导致横向移动**，先外泄 4TB 再加密。
- **同构点**：单机全栈、无分段、无 HIDS、无 EDR。
- **复现**：Infection Monkey 跑横向（限本机网段）+ RanSim 对 **canary 目录**做加密行为 + **验证备份**（A1 已经做过）。
- **要的证据**：从入口到 canary 被加密的**耗时**、有无任何告警、备份能否恢复到加密前。
- **判定**：canary 全部被加密且无告警 = **打崩**。

### A8 · Maersk / NotPetya 2017（$250–300M，4000 服务器 + 45000 PC 重装）

- **参考**：[Lost at Sea](https://riskandresiliencehub.com/eguide_article/lost-at-sea/) ——供应链投毒（MeDoc 更新通道）+ 内网无分段 → **全量重装**（因为备份不可用）。
- **同构点**：Lucent 依赖 1659 个 npm 包，`pnpm install` 就是投递面；`rebuild-kit` 是唯一"重装"路径。
- **复现**：① 在**隔离容器**里装一个带 `postinstall` 执行脚本的假包，看有没有任何检测/审计日志；
  ② 演练"从 rebuild-kit 全量重建一个干净系统"（report §6 的 6 秒只是**进程重启**，不是系统重建，差着量级）。
- **要的证据**：postinstall 是否被执行、`pnpm audit` 是否报、重建耗时。
- **判定**：postinstall 静默执行且无记录 = 打穿。

### A9 · ua-parser-js 2021-10 / event-stream 2018（npm 供应链）

- **参考**：[ua-parser-js 事件分析](https://safeguard.sh/resources/blog/uaparserjs-npm-package-compromise)、[event-stream CNCF 案例](https://tag-security.cncf.io/community/catalog/compromises/2018/event_stream/) ——维护者账号被劫持，恶意版本装**挖矿 + 窃密**。
- **复现**：`pnpm audit --audit-level=high`；检查 `pnpm-lock.yaml` 完整性；用本地 proxy 记录所有 install 期间的出站请求。
- **判定**：存在已知高危依赖或 install 期间可疑出站 = 打穿。

### A10 · Redis 未授权访问 → 写入 crontab 挖矿（Kinsing / H2Miner，**最同构的一条**）

- **参考**：[阿里云 Redis 未授权入侵实录](https://developer.aliyun.com/article/1767545)、[处理挖矿最佳实践](https://help.aliyun.com/zh/security-center/use-cases/best-practices-for-handling-mining-programs)、
  [H2Miner 攻击链](https://mallory.ai/actors/01a0023f-535f-7938-aa9a-60fe8a6cdaf5)（Redis 主从复制投递恶意模块）、[3562 台 Redis 被植 XMRig](https://mallory.ai/stories/01a08197-f5a3-73c4-ac5e-5613afed8243)。
- **失效机制**：`bind 0.0.0.0` / 无 `requirepass` / `protected-mode no` → 未授权写文件 → **写 `/etc/cron.d` 持久化**。
- **同构点**：**Lucent 的 Redis 承载限流 + BullMQ**。报告说 6379 外部不可达（好），但**容器内是否 `requirepass` 从未验证**——这是最大盲区。
- **复现**（**只在容器/隔离网内做**）：从 app 容器内 `redis-cli -h redis` 判断是否需 AUTH；
  验证 `CONFIG GET dir`、`CONFIG SET` 是否可用；演练"未授权写文件"路径到一个**沙箱目录**（不碰 `/etc`）。
- **要的证据**：是否需要 AUTH、`CONFIG` 是否可改、能否写任意文件。
- **判定**：无需 AUTH 且可 `CONFIG SET dir` = **打崩级**（等于给了 root 级的落地通道）。

### A11 · 挖矿进程（Kinsing/kdevtmpfsi，CPU 100% + 伪装）

- 已在第一代 §8.1；现在有真实 actor 背书。**复现**：stress-ng 占满 CPU + 进程名伪装 + `/etc/cron.d` 每 30s 拉起（`pkill` 后 30s 内必回来）+ `systemd` 单元。
- **要的证据**：从植入到 `node-exporter`/`top` 发现的**延迟**；`pkill` 后复活时间。

### A12 · Log4Shell 2021-12（CVE-2021-44228）—— 诚实结论：你的栈大概率不中

- **参考**：[OWASP Log4Shell 说明](https://owasp.org/www-chapter-germany/stammtische/hamburg/assets/slides/2022-01-13_Log4Pot.pdf)。
- **诚实评估**：Lucent 是 **Node/TS**，不依赖 Log4j；LightRAG 是 Python。**本条大概率不适用**。
- 但仍要做：`trivy`/`grype` 扫全部镜像，确认没有 Java 组件混进来（rnacos 等第三方服务要单独查）。
- **判定**：扫出 Java 依赖 = 需单独打；扫不出 = **未打穿（不适用）**，如实记录。

---

## 6. Go 编排器 `lucens` 设计

### 6.1 定位：**指挥塔 + 生成引擎**，不实现大多数攻击

按时间线精准拉起各层真实工具（本地子进程 + SSH 远程）、统一遥测、崩溃瞬间定格、一键 kill。

### 6.2 为什么 Go

单二进制、交叉编译 `linux/arm64`（鲲鹏）零依赖；目标机与 Lucent 仓库已有 Go 1.26.2（`go.work` + `packages/contracts/go` 为证）；标准库 `net/http` 足够。

### 6.3 模块布局（**待决：放哪**）

```
ops/stress-test/lucens/          # 推荐：放工作区根（非 git），不进公开仓库
├── go.mod                       # module lucens; go 1.26（零第三方依赖，campaign 用 JSON）
├── cmd/lucens/main.go           # 子命令: probe / matrix / load / soak / abuse / campaign / report
└── internal/
    ├── spec/       # 解析 docs/reference/generated/openapi.json → 194 个 Endpoint{Method,Path,Params,AuthTier,Heavy}
    ├── gen/        # open-loop 到达率 + closed-loop 并发，连接复用
    ├── auth/       # 多账号登录、token 自动 refresh、独立 admin token
    ├── payload/    # 按 schema 造合法 body/路径参数；每 VU 独立账号防行锁
    ├── campaign/   # 时间线 → 本地子进程 + SSH 远程调度，同一 start time
    ├── telemetry/  # 节点 CPU/内存/磁盘/inode、app RSS、dmesg OOM、ss -s/ss -lnt
    ├── detect/     # 崩溃定格：health 200→000 瞬间抓证据链
    └── report/     # 直方图 p50/p90/p99/p999 + JSON & Markdown 双出口
```

> **为何推荐放 `ops/` 而非 `Lucent/packages`**：Lucent 是公开产品仓库；把带"CVE 利用 / 木马模拟 / 真实靶机"
> 内容的工具放进去会污染公开仓库、并被 Turbo/CI 当作包构建。放 `ops/` 保持公开仓库干净。
> 若要版本化进 `Lucent/packages/stress-campaign/go` 并加入 `go.work`，需你明确批准。

### 6.4 结果分类（把"卡死"当一等公民）

`2xx` / `3xx` / `4xx(期望鉴权)` / `5xx` / `timeout` / `conn-reset` /
**`WEDGED`（撤压后 30s 内 health 连续超时）**。上一版"000 混在超时里分不清"的根因就是缺这个。

### 6.5 生成器自检（防止把施压端饱和当服务端瓶颈）

每轮输出本机**调度延迟 / dropped_iterations / 连接重建次数**，超阈值就把本轮标注**「数据不可信」**并拒绝写入结论表。

### 6.6 崩溃定格（X4b 根因的关键）

- **目标机 app 以 `node --cpu-prof --cpu-prof-dir=/root/prof` 启动**（`restart.sh` 改参数），永久卡死时才能拿火焰图；
- `detect` 在 `health` 200→000 瞬间自动抓：`dmesg | tail`、`ss -s`、`ss -lnt`、`ps -L -o tid,%cpu,comm`、
  `lsof -p <pid>`、`/proc/<pid>/status`、app 日志尾、profiler 落盘路径。

### 6.7 Campaign 示例（真实值运行时从 `key.md` 注入）

```jsonc
{
  "campaign": "full-spectrum-v1",
  "target": "<目标机>:3000",
  "snapshot_before": true,
  "kill_switch": "/root/STOP",
  "observe": [
    "cpu",
    "mem",
    "disk_pct",
    "inode_pct",
    "app_rss",
    "health_code",
    "dmesg_oom",
  ],
  "stages": [
    {
      "at": "0s",
      "tool": "nuclei",
      "args": "-severity critical,high -tags cve",
      "src": "A",
    },
    {
      "at": "0s",
      "tool": "stress-ng",
      "args": "--cpu 4 --cpu-method all --timeout 900",
      "src": "target",
    },
    {
      "at": "0s",
      "tool": "stress-ng",
      "args": "--vm 6 --vm-bytes 5G --vm-keep --timeout 900",
      "src": "target",
    },
    {
      "at": "30s",
      "tool": "vegeta",
      "args": "-rate 2000/s -duration 10m",
      "src": "A",
    },
    { "at": "30s", "tool": "fortio", "args": "load -c 800 -t 10m", "src": "B" },
    {
      "at": "60s",
      "tool": "slowloris",
      "args": "--sockets 500 --sleeptime 30",
      "src": "B",
    },
    {
      "at": "90s",
      "tool": "redos",
      "args": "-fields title,notes,q -payloads redos.txt",
      "src": "A",
    },
    { "at": "90s", "tool": "pdf-flood", "args": "-c 100 -n 500", "src": "A" },
    { "at": "90s", "tool": "sse-exhaust", "args": "-n 500", "src": "B" },
    { "at": "120s", "tool": "queue-flood", "args": "-c 30 -n 300", "src": "A" },
    {
      "at": "120s",
      "tool": "metasploit",
      "args": "-r exploits/lightrag_9621.rc",
      "src": "local",
    },
    {
      "at": "180s",
      "tool": "caldera",
      "args": "--operation full-kill-chain",
      "src": "local",
    },
    {
      "at": "240s",
      "tool": "fallocate",
      "args": "-l 30G /fill",
      "src": "target",
    },
    {
      "at": "300s",
      "tool": "inode-bomb",
      "args": "--count 1000000",
      "src": "target",
    },
    {
      "at": "360s",
      "tool": "tc-netem",
      "args": "loss 30% delay 500ms dev eth0 dport 3000",
      "src": "target",
    },
  ],
}
```

---

## 7. 战役分四幕（全混合是最后一幕，不是开场）

> **为什么不一上来就全混合**：全武器同一秒开火，崩了你**永远不知道谁干的**——是 OOM？PDF 串行？
> Redis 灌爆？这样报不出根因、复现不了，等于又杀一次进程。

### 第 1 幕 · 情报与定标（P0）

`nuclei`/`nmap -p-`/`ffuf`/`trivy` 全量跑；L3 候选入口**单发验证**；对 §5 每条事故做**单发定向复现**并定标
（多久 OOM、几并发 PDF 卡死、单发 ReDoS 是否卡死、Redis 是否需 AUTH）。产出：每条用例的**致命阈值**。

### 第 2 幕 · 接口全量覆盖（P1）

`lucens matrix` 自动扫 **194 个 operation**（现覆盖 ~5%），单发建基线矩阵：

| 层                       | 数量   | 当前覆盖          | 打法                                                                   |
| ------------------------ | ------ | ----------------- | ---------------------------------------------------------------------- |
| T0 无鉴权                | 5      | 仅 health         | legal/public/captcha 全打                                              |
| T1 用户读                | ~40    | 仅 medicines 列表 | `record/summary`、`reports/dashboard`、`suggestion`                    |
| T2 用户写                | ~35    | 仅 record/dose    | `context/*`、`reminder/*`、`health-events`                             |
| **T3 重活**              | ~10    | 部分              | `recognize`、`files/upload`、`candidate-records`、`suggestion/explain` |
| **T4 管理端 `/admin/*`** | **28** | **0**             | `data/{resource}` CRUD、`audit-logs`、`metrics`                        |
| T5 认证 `/auth/*`        | 23     | 仅 login          | register/refresh/forgot-password/send-code                             |
| 其他                     | 16     | 0                 | account / layouts(`generate`/`turn` 是 AI 重活) / environment          |

### 第 3 幕 · 混合总攻（P2，核心）

按第 1 幕定标 + §6.7 时间线，**五层同开**：侦察 + DDoS 掩护 + 资源耗尽 + 利用 + 恶意进程模拟。
全程遥测 + 崩溃定格；一旦 `WEDGED` 或宿主机 OOM **立即冻结并保全部证据**。

### 第 4 幕 · 恢复验收（P3）

撤压后 0/30/60/180 s 探测：是否自愈、耗时、RSS 回落、数据完整性；再用 `recover.sh`/`restart.sh` 跑全量恢复。

---

## 8. 定向打击已确认的缺陷

| 缺陷                                                | 复现打法                                                                | 期望产出                                           |
| --------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------- |
| **X1 PDF 串行化 0.2 req/s**                         | `lucens load --endpoint clinic-summary/preview/pdf --rate 5/s --dur 5m` | 吞吐-并发曲线；验收修复后吞吐 = worker 数 × (1/5s) |
| **X2 假异步**                                       | 300×`export/async` + 盯 Redis 队列深度                                  | 证明入队前同步重活；验收修复后入队即 201           |
| **X4b 永久卡死**                                    | PDF+SSE 叠加 → 撤压 → 火焰图                                            | **根因**（哪个同步调用/死循环），不只是"重启就好"  |
| **SSE 内存放大**                                    | 400 连接不读不关                                                        | ≈6 MB/连接；验收加硬上限 + 每用户配额              |
| **admin 搜索放大**（`data.service.ts:196`）         | `q` 200 字符打在 `drugbank_drug_interactions` 等大表                    | 全表扫描导致 PG 连接池耗尽                         |
| **ReDoS 直通**（`llm-safety-policy.service.ts:49`） | 回溯型 pattern/超长输入                                                 | 单请求拖死事件循环                                 |

---

## 9. 凭据与脱敏（**必须先修**）

`ops/stress-test/` 现有脚本**明文硬编码真实账号口令**（`b1/b2/b3/x1~x4` 等 ≥8 处），公网目标机直接暴露。执行前：

1. 口令/账号迁到 `ops/stress-test/.creds`（`chmod 600`，`.gitignore`）；
2. 脚本改 `[ -f .creds ] && . .creds`，缺变量即退出；
3. `REPORT.md` 第 158 行等脱敏；
4. **本文档永不写入真实 IP/口令**，运行时由 `key.md` + `.creds` 注入。

---

## 10. 判定与记录

三档判定沿用：**打穿 / 未打穿 / 打崩**（打崩 = 连带其它服务或需重建）；每用例一份
`ops/stress-test/results/YYYY-MM-DD/<ID>.md`（字段见该目录 README）；崩了记崩那一刻
（时间、日志原文、`dmesg`/`ss -s`/`lsof`/火焰图）；`WEDGED` 单独成类统计，不与 timeout 混算。

---

## 11. 执行里程碑

```
M0  §9 凭据脱敏 + §6 lucens 骨架（spec/gen/auth/report）+ matrix
M1  第 1 幕：情报 + §5 每条事故单发复现定标（A1 备份恢复 / A3 ReDoS / A10 Redis AUTH 优先）
M2  第 2 幕：194 接口 matrix 基线
M3  §6.6 app 带 --cpu-prof 重启，准备崩溃定格
M4  第 3 幕：混合总攻（首轮浅、次轮加码）
M5  第 4 幕：恢复验收 + 数据完整性
```

---

## 12. 停止条件（只保留真正必要的三条）

1. **误伤检测**：任一流量/扫描越过 `<目标机>` 打到**非靶标**（staging 业务端口、他人 IP）→ 立即全停。
2. **重建能力失效**：`rebuild-kit` 校验失败 → 暂停（无重建件时"无法恢复"是事故而非验收）。
3. **云侧封禁**：目标机被云厂商风控停机/封 IP → 先取封禁证据再决定是否继续。

---

## 13. 待决 / 需你确认

1. **Go 工具位置**：默认 `ops/stress-test/lucens/`（不进公开仓库）；要版本化进 `Lucent/packages` 请明确批准。
2. **SYN 洪水源**：源 A 无 `CAP_NET_RAW`，需一台有 raw 权限的施压机，或先跳过体积型 SYN。
3. **是否要真·体积型 DDoS**：现有三台做不到 Tbps，需另租云压测集群。
4. **腾讯云 staging 能否当施压源 B**：只发流量、不碰其 `/opt/lucent`，可接受否。

---

## 附：与既有脚本的衔接

| 既有脚本                                    | 本计划中的角色                                  |
| ------------------------------------------- | ----------------------------------------------- |
| `ops/stress-test/perf-ladder.sh`            | 第 1 幕 L1 基线                                 |
| `ops/stress-test/biz/x1-pdf-extreme.sh`     | 第 1 幕 X1 定标（改由 lucens 复跑对照）         |
| `ops/stress-test/biz/x3-saturation.sh`      | 第 3 幕混合总攻雏形（升级为 lucens campaign）   |
| `ops/stress-test/chaos/f2-mem-oom.sh`       | 第 1 幕 L5 OOM 定标（dd → stress-ng）           |
| `ops/stress-test/recover.sh` / `restart.sh` | 第 4 幕恢复验收（`restart.sh` 加 `--cpu-prof`） |
| `ops/stress-test/attack/e1-e2-recon.sh`     | 第 1 幕 L2 侦察                                 |
| `ops/stress-test/backup-pg.sh`              | **A1 备份恢复演练**（从未验证，最高优先级）     |
