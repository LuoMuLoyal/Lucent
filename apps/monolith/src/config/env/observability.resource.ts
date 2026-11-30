/**
 * OTel 资源属性的取值解析（Semantic Conventions）。
 *
 * 单独成文件而不是内联在 `tracing.ts` 里，有两个原因：
 * ① `tracing.ts` 是 `main.ts` 的第一个 import，运行在 ConfigModule 之前、只能读裸
 *    `process.env`；把解析逻辑抽出来才能被单测直接覆盖，不必每次拉起整个 SDK；
 * ② 这些键的默认值要与 `environment.validation.ts` 的 zod 默认值**保持同步**，
 *    两处放一起容易漂移，抽成单一函数后只有一个地方需要核对。
 *
 * 为什么这几个属性必须显式给：平台侧（OpenObserve / SigNoz / VictoriaTraces）靠
 * `service.name` 做服务维度过滤、靠 `deployment.environment.name` 区分生产与预发。
 * 缺前者会退化成 OTel SDK 的 `unknown_service:node`，缺后者会让 staging 的流量混进
 * 生产统计 —— 两者都是**静默**的，不会产生任何错误日志。
 */

/** 默认服务名。与 `environment.validation.ts` 的 zod 默认值必须一致。 */
export const DEFAULT_SERVICE_NAME = 'lucent-monolith';

/**
 * 环境属性名。
 *
 * 用新语义名 `deployment.environment.name`：老写法 `deployment.environment` 已在
 * OTel semantic-conventions 中弃用，新平台的筛选器按新名建，写老名会被当成普通
 * 自定义属性（查得到、筛不到）。
 */
export const DEPLOYMENT_ENVIRONMENT_ATTRIBUTE = 'deployment.environment.name';

/**
 * 解析生效的 `service.name`。
 *
 * 优先 `OTEL_SERVICE_NAME`（OTel 标准变量），回落到 `DEFAULT_SERVICE_NAME`。
 * 空白字符串按「未设置」处理：`OTEL_SERVICE_NAME=` 这种写法在 shell 与 compose
 * 里都很常见，若不折叠会把服务名写成空串，比用默认值更难排查。
 */
export function serviceNameFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const raw = env['OTEL_SERVICE_NAME'];
  const trimmed = raw?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : DEFAULT_SERVICE_NAME;
}

/**
 * 解析生效的部署环境名。
 *
 * 优先 `OTEL_RESOURCE_ATTRIBUTES` 里的 `deployment.environment.name`（让运维能用
 * OTel 标准方式覆盖）；否则回落到 `NODE_ENV`。`NODE_ENV` 缺省按 `development`
 * 处理，与 `environment.validation.ts` 的默认值一致。
 */
export function deploymentEnvironmentFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromAttributes = parseResourceAttributes(
    env['OTEL_RESOURCE_ATTRIBUTES'],
  )
    .get(DEPLOYMENT_ENVIRONMENT_ATTRIBUTE)
    ?.trim();
  if (fromAttributes != null && fromAttributes.length > 0) {
    return fromAttributes;
  }
  const nodeEnv = env['NODE_ENV']?.trim() ?? '';
  return nodeEnv.length > 0 ? nodeEnv : 'development';
}

/**
 * 解析 OTel 标准的 `OTEL_RESOURCE_ATTRIBUTES`（`k1=v1,k2=v2`）。
 *
 * 只做最小实现：逗号分隔、等号切分、忽略空段与没有 `=` 的段。值里的 URL 可能自带
 * 逗号，OTel 规范对此的官方答案是「用百分号编码」，这里不额外解码 —— 与 SDK 行为
 * 保持一致即可，本仓库只用到 git SHA 与环境名这类无逗号的值。
 */
export function parseResourceAttributes(
  raw: string | undefined,
): Map<string, string> {
  const parsed = new Map<string, string>();
  if (raw == null || raw.trim().length === 0) {
    return parsed;
  }
  for (const pair of raw.split(',')) {
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const key = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (key.length === 0) continue;
    parsed.set(key, value);
  }
  return parsed;
}

/**
 * 组装要写进 OTel resource 的属性集合。
 *
 * 合并顺序（后者覆盖前者）：
 * 1. `OTEL_RESOURCE_ATTRIBUTES` 的全量内容 —— 让运维能附加任意自定义属性；
 * 2. 显式解析出的 `service.name` 与 `deployment.environment.name` —— 保证这两项
 *    **一定有值**且不依赖运维是否填了第 1 项。
 *
 * `service.name` 放在最后覆盖：它与 `OTEL_SERVICE_NAME` 同源，而
 * `OTEL_SERVICE_NAME` 的优先级高于 `OTEL_RESOURCE_ATTRIBUTES` 里的同名键，
 * 这与 OTel SDK 的既定行为一致。
 */
export function collectResourceAttributes(
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [key, value] of parseResourceAttributes(
    env['OTEL_RESOURCE_ATTRIBUTES'],
  )) {
    attributes[key] = value;
  }
  attributes['service.name'] = serviceNameFromEnv(env);
  attributes[DEPLOYMENT_ENVIRONMENT_ATTRIBUTE] =
    deploymentEnvironmentFromEnv(env);
  return attributes;
}
