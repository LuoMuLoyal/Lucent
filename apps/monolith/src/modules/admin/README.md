---
type: module-design
title: 管理端身份与权限
description: 管理端共享身份、角色权限判定与管理员 API。管理员是已认证的 `User` 加一条 `AdminUser` 记录；认证沿用 Lucent J…
status: stable
generated:
  by: "team:backend"
  at: "2026-12-13T16:20:00Z"
x-lucent-id: mod-admin
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# admin

## 模块意图

管理端共享身份、角色权限判定与管理员 API。管理员是已认证的 `User` 加一条 `AdminUser` 记录；认证沿用 Lucent JWT，不建第二套密码或 session。

## 边界

- 管：封闭角色与权限矩阵、管理员身份解析、管理 API。
- 不管：用户登录与凭证、通用数据库 CRUD、前端权限作为安全边界。
- `AdminUser` 只记录用户外键和角色；权限集合固定在 `constants/permissions.ts`。

## 角色能力

- `SUPER_ADMIN`：全部权限，含 `data:read`、`data:write`、`admin:manage`。
- `ADMIN`：指标、用户读写、审计、内容读写、运维读写（`ops:read`/`ops:write`）和通用数据只读（`data:read`）；不含 `data:write` 与 `admin:manage`；全队列读写。
- `EDITOR`：仅内容读取与写入；无队列与通用数据权限点。
- `VIEWER`：指标、用户、审计、内容、运维只读与通用数据只读（`data:read`）；全队列只读。

权限在 `constants/permissions.ts` 固定；`GET /api/v1/admin/me` 返回身份资料、角色和服务器派生的权限集合。

每个注册队列各派生一个读点与写点（`queue:<name>:read` / `queue:<name>:write`），队列清单与点位由 `common/queue/queue-names.ts` 的 `QUEUE_NAMES` 单一来源生成——新增队列自动获得两个权限点，无需改本模块。

## API Surface

- `GET /api/v1/admin/metrics/overview`：`metrics:read`，只返回聚合账户和产品事件计数。
- `GET /api/v1/admin/metrics/funnel`：`metrics:read`，委托 product owner 服务 `ProductFunnelService` 的窗口聚合（UTC 日历日、小样本抑制、计数不含用户/健康内容），保留旧 `/api/v1/user/product/funnel`。该端点放在独立的 `admin-metrics.module.ts` 而非本模块：`product` 已 import `AdminModule`（取 `AdminGuard`），反向再 import 会成环——新模块只单向依赖两者，依赖图保持无环。
- `GET /api/v1/admin/dependencies`：`ops:read`，返回 LightRAG/Semantica/Mem0 启用开关、`capabilities`（env toggle/choice 目录解析结果，见 `config/capabilities/catalog.ts`），以及 deep health（app/database/cache）摘要；不含 base URL、密钥或内部主机名。受 `ADMIN_API_ENABLED` 门控（false 时整模块不装载）。
- `GET /api/v1/admin/runtime-config`：`ops:read`，当前 runtime-config 快照；prompt 只给指纹，不含密钥类键。
- `POST /api/v1/admin/ops/retention/run`：`ops:write`，`dryRun`（默认 true）预览或实跑 retention 各分类删除计数。
- `GET /api/v1/admin/ops/knowledge/imports`：`ops:read`，药品知识库导入批次状态汇总与最近 20 条。
- `POST /api/v1/admin/ops/lightrag/reindex`：`ops:write`，从 chunk 表重建 LightRAG workspace（`qa`/`leaflet`，可 `reset`/`limit`/`dryRun`）；不等待 pipeline 跑干。
- `POST /api/v1/admin/export-requests/:id/retry`：`ops:write`，失败/不可用导出单重回队。
- `POST /api/v1/admin/notifications/send`：`ops:write`，为最多 100 个未删除用户创建 `system_announcement` 站内通知并可选择 JPush 推送，同时落批次与逐收件人推送投递记录；任一收件人不存在则整批 404，写入走 notifications owner，逐收件人返回 created/failed 与 push sent/not_configured/failed/skipped，审计 `admin.notifications.send`（只记计数与 push 开关，不记正文）。
- `GET /api/v1/admin/notifications/push-deliveries`：`ops:read`，分页列出管理端通知的推送投递记录（可按 `status`/`batchId`/`userId` 过滤），含用户邮箱、批次标题、尝试次数与最近错误。
- `POST /api/v1/admin/notifications/push-deliveries/:id/retry`：`ops:write`，只重试 `failed` 的推送投递（`sent`/`not_configured`/`skipped`/`pending` → 400；未知 → 404），只重发 JPush，不重建站内通知；结果回写状态、尝试次数与错误并审计 `admin.notifications.push.retry`。每次发送（含 `push:false`）会落 `AdminNotificationBatch` 与逐收件人 `AdminPushDelivery`（`push` 关闭时状态 `skipped`）。
- `POST /api/v1/admin/analysis/:userId/refresh`：`ops:write`，代一个用户发起今日分析手动刷新（可带 `date`）；复用 AnalysisService/AnalysisQueueService 的冷却、源版本与预算约束，审计 `admin.analysis.refresh`。该端点在 AdminOpsModule 中单独挂载，AnalysisModule 因此导出 AnalysisService、AnalysisQueueService 与 materialization token。
- `GET /api/v1/admin/shares/clinic-summary`：`users:read`，跨用户 clinic-summary 分享列表（无 tokenHash）。
- `GET /api/v1/admin/connectors`、`GET /api/v1/admin/connectors/:id`：`ops:read`，跨用户列出/查看 MCP 连接器摘要（含 `userEmail`、`lastStatus`、`toolCount`、`hasCredential`）；列表支持 `page`/`limit`(≤100)/`q`/`userId`/`status`/`enabled`。
- `PATCH /api/v1/admin/connectors/:id`、`POST /api/v1/admin/connectors/:id/probe`、`DELETE /api/v1/admin/connectors/:id`：`ops:write`，启用/改名、探测刷新工具缓存、删除；委托 `connectors` 模块 owner 服务，并写审计。
- `GET /api/v1/admin/skills`、`GET /api/v1/admin/skills/:id`：`ops:read`，跨用户列出/查看技能摘要（只给 `bodyChars`，不回 body 正文）。
- `PATCH /api/v1/admin/skills/:id`、`DELETE /api/v1/admin/skills/:id`：`ops:write`，启用/改名描述、删除；委托 `connectors` 模块 `SkillsService`，并写审计。
- `GET /api/v1/admin/users`、`GET /api/v1/admin/users/:id`：`users:read`，只返回账户摘要，不包含健康资料；列表 `limit` 最大为 100。
- `GET /api/v1/admin/users/:id/related`：`users:read`，聚合该用户在所有 user-owned 表的记录，按域分组（account/health/medication/records/events/suggestions/assistant/notifications/privacy/telemetry），每组返回各资源的预览 `items` 与 `total`；`limit`（≤50，默认 10）逐段生效，完整列表翻 `/admin/data/:resource?userId=…`；一行表（`user-profiles`/`user-notification`）按 `userId` 直取；敏感列同样剔除；未知用户 → 404。
- `PATCH /api/v1/admin/users/:id/status`、`DELETE /api/v1/admin/users/:id`：`users:write`，停用/启用与软删；委托 `user` 模块 `UserAdminService`（状态/软删）与 `auth` 模块 `AuthSessionAdminService`（停用/删除后强制下线），审计记 actor/target 与前后态。自身账号与 `SUPER_ADMIN` 目标一律 403。
- `DELETE /api/v1/admin/users/:id/sessions/:sessionId`：`users:write`，撤销指定会话（强制下线）；非本人/不存在 → 404。
- `DELETE /api/v1/admin/users/:id/shares/:shareId`：`users:write`，撤销 clinic-summary 分享链接；不存在/非本人 → 404，重复撤销幂等 204（`admin/services/shares.service.ts` 直写，见其头注释的成环说明）。
- `GET/PUT/DELETE /api/v1/admin/admins[/:userId]`：`admin:manage`（仅 SUPER_ADMIN），列出/授予或改派/撤销管理员角色；不能改自己角色、不能撤销最后一个 `SUPER_ADMIN`。
- `GET /api/v1/admin/audit-logs`：`audit:read`，只返回操作者与资源摘要（含 `actorEmail`，按 `actorUserId` 联表；账号已删则为 `null`），不返回 metadata、IP 或 user-agent；列表支持 `from`/`to`（ISO）与 `limit`（最大 100）。
- `GET/PUT /api/v1/admin/content/legal`：读写权限分别为 `content:read` / `content:write`；写路径调用 legal owner service、失效公开缓存并记录 actor 与变更摘要。
- `GET/POST/PUT/DELETE /api/v1/admin/content/safety-tips`：读写权限分别为 `content:read` / `content:write`；写路径调用 medicines owner service、失效缓存并审计 actor 与前后摘要。
- `GET/PUT /api/v1/admin/content/qa-chunks[/:id]`：读写权限分别为 `content:read` / `content:write`；列表支持 `page`/`limit`(≤100)/`q`(跨 `qaId`/`question`/`answer`，大小写不敏感)/`safetyLabel` 过滤（取值 `safe`/`caution`/`blocked`，对齐导入脚本的 `safety_label` CHECK 约束），写路径调用 medicines owner service 并审计 actor 与前后摘要。`qaId` 不可改（语料身份，检索索引文档名为 `qa:<qaId>:0`）；编辑只落库，assistant 检索走 LightRAG `qa` workspace，重建索引后才生效；重新导入会覆盖整表。
- `GET/POST/PUT/DELETE /api/v1/admin/data/:resource[/:id]`：通用数据层。读需 `data:read`，写需 `data:write`（仅 `SUPER_ADMIN`）。`:resource` 是 `constants/resource-registry.ts` 的 kebab-case 键，未知键 → 404。列表支持 `page`/`limit`(≤100)/`q`/`userId`/`sort`/`order`；行按 `omitFields` 剔除敏感列。写入按 `writableFields` 白名单（未声明字段 → 400），`readOnly` 资源 → 403，软删表 `DELETE` 走 `deletedAt` 软删，唯一冲突 409、缺行 404。审计 `admin.data.{create,update,delete}` 只记字段名不记值。`admin-users`、`user-sessions`、`user-clinic-summary-shares`、`users`、`legal`、`medicine-safety-tips` 为只读，分别由 `/admin/admins`、auth 会话撤销、clinic-share 端点、`PATCH /admin/users/:id/status` 与软删、`/admin/content/legal`、`/admin/content/safety-tips` 承担写入（后两者负责缓存失效）；Tickets/Agent 六表、DrugBank 扩展表、Onsides、Layout、DomainEvent、UserMedicineNotifyMark 以只读方式接入浏览器。

## 队列面板（/admin/queues）

bull-board 面板，直接挂在 Fastify 上（不经 Nest 控制器），与 `/api` 前缀和版本化无关，**不新开端口**。队列清单来自 `BullmqQueueFactory.getQueues()` 的进程内注册表；`REDIS_URL` 未配置时为空列表。

- **鉴权**：所有 `/admin/queues/*` 请求沿用 Lucent 访问 JWT（HS512 + issuer/audience）并校验 `AdminUser` 角色；未登录 401、已登录非管理员或无队列读点 403。面板自带 UI 无法附加 `Authorization`，因此运维以 `?access_token=<jwt>` 打开一次即换取面板路径限定的 `HttpOnly` + `SameSite=Lax` 短时 cookie。管理端控制台的 `Queues` 入口会自动带上当前 access token 完成这次握手（`admin/src/components/layout/data/external-links.ts`）。
- **按队列收权**：只读范围交给 `BullMQAdapter.setVisibilityGuard`（每队列读点过滤列表、详情、worker 与调度器）；写操作在 bull-board 的 `before` 钩子校验——队列级变更要该队列写点，全局暂停/恢复要全队列写点。能力全开，不设 `readOnlyMode`。
- **审计口径**：非 `GET` 的 `/admin/queues/api/*` 请求经 Fastify `onResponse` 写 `audit_logs`，`action` 形如 `admin.queue.<verb>`（全局暂停/恢复为 `admin.queue.pauseAll` / `resumeAll`），`resource_type` 为 `queue`，`resource_id` 为目标队列，metadata 记 method/path/status。拒绝的写请求同样留痕。

## 显式初始化

管理员提升必须先有 active 且已验证邮箱的用户，再显式执行 `pnpm admin:seed <email> <role>`。安装、启动和迁移不会自动授予管理员。

## 内部结构

- `services/console.service.ts`：只读聚合、用户摘要和审计列表编排；由模块 barrel 导出供 API provider 调用。
- `services/admins.service.ts`：`admin_users` 写所有者——列出/改派/撤销管理员角色，强制「不得改自己」「不得撤销最后一个 SUPER_ADMIN」两条自锁不变量。
- `services/shares.service.ts`：撤销他人 clinic-summary 分享（直写 `user_clinic_summary_share`，绕开与 `reports` 的模块环）。
- `constants/resource-registry.ts`：全表矩阵单一来源——75 个资源各自的 kebab-case 键、Prisma 模型名、`idField`、软删/只读标志与 `searchFields`/`filterFields`/`omitFields`/`writableFields`。新增表只需在此定义。
- `services/data.service.ts` / `controllers/data.controller.ts`：按注册表驱动通用 CRUD，经受控 `unknown` 转型访问 Prisma delegate，写路径先过白名单再落审计。
- `services/user-related.service.ts`：`GET /admin/users/:id/related` 的聚合扇出——遍历 `ADMIN_USER_RELATED_GROUPS`，复用 `AdminDataService` 的过滤与脱敏，逐段返回预览。
- 用户生命周期写（停用/软删）由 `user` 模块 `UserAdminService` 提供，会话撤销由 `auth` 模块 `AuthSessionAdminService` 提供；Admin 只负责鉴权、自身/超管守卫与 API 编排。
- 内容变更写服务由 `legal` 和 `medicines` 所有者模块提供，Admin 只负责鉴权和 API 编排。
- `guards/admin.guard.ts`：要求已登录用户具备任一管理员角色。
- `guards/admin-permission.guard.ts`：按 `@RequirePermission()` 执行细粒度权限检查。
- `constants/permissions.ts`：角色到权限的代码矩阵。
- `services/queue-panel.service.ts`：`OnApplicationBootstrap` 里装配 bull-board、按队列设置可见性守卫、注册鉴权与审计钩子。
- `services/queue-panel-auth.service.ts`：面板 JWT 校验 + 角色解析为按队列权限点。
- `constants/queue-panel.constants.ts` / `services/queue-panel.utils.ts`：面板路径、cookie 名与请求/审计路径解析（纯函数）。

## 测试承接

`controllers/admin.controller.spec.ts`、`services/access.service.spec.ts`、`services/admins.service.spec.ts`、`services/console.service.spec.ts`、`services/data.service.spec.ts`、`services/user-related.service.spec.ts`、`dto/admin-identity.dto.spec.ts`、`dto/admin-users.dto.spec.ts`、`dto/admin-audit-logs.dto.spec.ts`、`dto/admin-data.dto.spec.ts`、`guards/admin.guard.spec.ts`、`guards/admin-permission.guard.spec.ts`、`constants/permissions.spec.ts` 与 `constants/resource-registry.spec.ts`。通用数据端点由 `test/e2e/admin/admin-data.e2e-spec.ts` 覆盖（401/403/只读拒绝/白名单/软删/敏感列剔除/审计落点），用户详情聚合端点（分组/脱敏/未知用户 404）也在该文件。用户生命周期端点由 `test/e2e/admin/admin-management.e2e-spec.ts` 覆盖（401/403/自身与超管守卫/审计落点）；内容写入审计由 `legal/services/admin.service.spec.ts` 与 `medicines/services/admin.service.spec.ts` 覆盖（含 QA 语料 chunk 的列表分页/过滤/写审计）；HTTP auth/audit 集成断言位于 `test/e2e/product/product.e2e-spec.ts`。

队列面板由 `services/queue-panel-auth.service.spec.ts`（JWT → 角色 → 权限点）与 `services/queue-panel.utils.spec.ts`（cookie/路径解析）覆盖；`services/queue-panel.service.spec.ts` 用真实 Fastify 实例断言路由、握手、写授权与审计落点；端到端 401/403/200 与「变更落 `audit_logs` 并可从 `GET /api/v1/admin/audit-logs` 查到」由 `test/e2e/admin/queue-panel.e2e-spec.ts` 承接。
