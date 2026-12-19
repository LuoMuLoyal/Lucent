---
type: module-design
title: 环境快照参考数据
description: 环境快照（花粉/紫外线/空气质量/温湿度），供 Today/Mine 等上下文表面消费；配置高德天气后温度与湿度切为实况，失败回落静态参考。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-19T00:00:00Z'
x-lucent-id: mod-environment
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# environment

环境快照数据（花粉/紫外线/空气质量/温湿度），供 Today/Mine 等上下文表面消费；
Luminous 端仍待接入。

## Endpoints（事实源 = openapi.json）

- `GET /api/v1/environment/snapshot?lat=&lon=` — **公开只读，无需鉴权**。
  `lat`（-90..90）/`lon`（-180..180）均可选；缺任一坐标返回 `default` 区域静态数据。
  - `dataSource: 'static'`：全部指标来自随服务捆绑的参考表。
  - `dataSource: 'live'`：`AMAP_WEATHER_ENABLED=true` 且给出完整坐标时，经高德
    逆地理编码 + 天气实况取实时**温度与湿度**；`regionHint` 优先使用高德城市名，
    `updatedAt` 取高德 `reporttime`（北京时转 UTC ISO，缺失时取本次时间）。
    花粉 / 紫外线 / 空气质量高德天气 API 不提供，仍取静态参考；`feelsLike` 无
    对应字段，与实时 `celsius` 相同。
  - 上游超时、HTTP 失败、响应不可用或未配置时**回落静态快照**（`dataSource: 'static'`），
    不向调用方抛错。
- 响应是 `EnvironmentSnapshotDto` 资源本身（不包成功信封）：`pollen/uv/
airQuality/temperature/humidity/updatedAt/dataSource/regionHint`。
  `dataSource: 'static'` 时客户端必须标注为近似/参考数据。

## 静态参考实现（`config/reference.ts`）

数据是随服务捆绑的静态常量表，无数据库迁移、无外部 API key：

- 区域判定：中国温带带（lat 18–54 且 lon 73–135）→ 按 |lat| 分
  `tropical` / `high_latitude` / 南/北中纬带；坐标不全回落 `default`。
- 每个区域一份固定 profile（花粉等级/主要类型、UV 指数与等级、AQI 与
  等级/首要污染物、温度/体感、湿度）；`updatedAt` 为常量时间戳。
- 契约中的「按月/按季平均」在当前实现里简化为每区域单一静态快照，
  无季节/月份维度。

## 实况天气（`config/amap-weather.ts` + `services/amap-weather.service.ts`）

- 配置：`AMAP_WEATHER_ENABLED`（默认 `false`）、`AMAP_WEATHER_KEY`（高德 Web
  服务 Key，开启时 env 校验必填，只从 `.env` 注入，不写日志/快照）、
  `AMAP_WEATHER_TIMEOUT_MS`（默认 4000，500–15000）。
- 查询链：`GET /v3/geocode/regeo` 用 `lon,lat` 取 `addressComponent.adcode`
  → `GET /v3/weather/weatherInfo?city=<adcode>&extensions=base` 取 `lives[0]`
  的 `temperature_float|temperature` 与 `humidity_float|humidity`。
- 缓存：进程内按两位小数坐标（约 1 km）缓存 10 分钟、上限 500 条，仅缓存成功
  结果（LRU 近似淘汰最旧条目）；减少公开端点的上游配额消耗。
- 隐私：Lucent 不落库、不追踪用户位置；启用实况且给出完整坐标时，坐标会发给
  高德 REST API 用于逆地理编码与天气查询。

## 边界与非目标

- Lucent 只提供数据，Luminous 负责展示，不得自行计算或另找数据源。
- 不做位置追踪、不做医疗建议、不做环境变化推送告警、不提供历史环境数据 API。
- 在不提供粉/UV/AQI 数据源的情况下，不把这些指标伪造成实况值。

## Dependencies

- 引用：`ConfigService`（全局 ConfigModule）与 Node `fetch`；无 Prisma 依赖。
- 被引用：`app.module` 注册；无其他模块消费。

## Tests

`environment.controller.spec.ts`、`services/snapshot.service.spec.ts`、
`services/amap-weather.service.spec.ts`、`config/reference.spec.ts`、
`config/amap-weather.spec.ts`。
