/**
 * 产品事件的应用层命令形状 —— 不复用 HTTP 层的 zod 输出类型。
 *
 * `application/` 不得依赖 `adapters/`（`arch:check` 会拦）。投递层把校验过的
 * 请求体映射成这些形状。
 */

/**
 * 未来偏移窗口：`occurredAt` 最多允许超前多久。
 *
 * 超过它的写入永远无法匹配 90 天保留清理（清理按 `occurredAt` 扫），
 * 等于数据永远留着——所以服务端要在写入前挡住。
 */
export const MAX_PRODUCT_EVENT_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

/** 一条待记录的事件（已过 HTTP 校验，仍需服务端边界校验）。 */
export interface ProductEventCommand {
  clientEventId: string;
  name: string;
  surface: string;
  result: string;
  eventStatus?: string | undefined;
  suggestionRuleCode?: string | undefined;
  appVersion: string;
  platform: string;
  occurredAt: string;
}

/** 漏斗查询的时间窗输入。 */
export interface FunnelQuery {
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
}
