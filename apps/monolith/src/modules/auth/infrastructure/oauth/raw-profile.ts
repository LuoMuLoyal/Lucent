import { toJsonValue } from '../../../../prisma/index.js';

/**
 * 原始响应 → 端口要求的 `Record<string, unknown>`。
 *
 * ## 为什么需要这一跳
 *
 * `toJsonValue` 会把未知值收成可序列化的 Json 文档。端口契约要的是
 * 「一个可 JSON 序列化的对象子集」，不带任何 ORM 类型。
 *
 * ## 为什么不是简单的 `as`
 *
 * 调用点传的都是对象字面量（`{ sub, email, name }`），运行时一定是对象。
 * 但断言之前先过 `toJsonValue` 做一次清洗（去掉 `undefined`、确保可
 * 序列化），保留原有的数据卫生保证——那个保证原先就存在，只是类型收窄到了
 * `Record<string, unknown>`。
 *
 * ## 谁决定落库
 *
 * 结果随 `OAuthProviderProfile.rawProfile` 交给
 * `infrastructure/persistence`，由那里决定写不写、写成什么形状。
 * 本函数不碰数据库。
 */
export function toRawProfile(value: object): Record<string, unknown> {
  return jsonObject(toJsonValue(value));
}

function jsonObject(
  value: ReturnType<typeof toJsonValue>,
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    result[key] = entry;
  }
  return result;
}
