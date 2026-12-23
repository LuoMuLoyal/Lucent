/**
 * User-facing OpenAPI filter for the generated GraphQL gateway.
 *
 * GraphQL exposes the same user capabilities as REST; operational and admin
 * surfaces stay off the user schema:
 * - `/api/v1/admin/**` — admin control plane (`ADMIN_API_ENABLED`);
 * - `/api/v1/health/**` — internal liveness/readiness probes;
 * - `/api/v1/channels/internal/**` — sidecar-to-Lucent internal endpoints.
 *
 * The filter also ensures the bearer scheme that exported operations reference
 * exists in `components.securitySchemes`, because `openapi-to-graphql` validates
 * every `security` requirement against it. The exported contract omits the
 * scheme (clients only need operation shapes), so this normalization belongs to
 * the GraphQL input view rather than the shared OpenAPI artifact.
 */

export const GRAPHQL_EXCLUDED_PATH_PREFIXES = [
  '/api/v1/admin',
  '/api/v1/health',
  '/api/v1/channels/internal',
] as const;

// Origin is irrelevant: the runtime fetcher extracts pathname + search and
// forwards in-process through Fastify inject. Loopback is used only because
// openapi-to-graphql validates that `baseUrl` is an absolute URL.
export const GRAPHQL_BASE_URL = 'http://127.0.0.1';

export const GRAPHQL_BEARER_SCHEME = 'access-token';

export const GRAPHQL_BEARER_SECURITY_SCHEME = {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
} as const;

export function isGraphqlUserPath(path: string): boolean {
  return !GRAPHQL_EXCLUDED_PATH_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

type OpenApiDocument = {
  paths?: Record<string, unknown>;
  components?: {
    securitySchemes?: Record<string, unknown>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

/**
 * Returns a deep-cloned OpenAPI document with only user-facing paths and the
 * bearer security scheme present for generator validation.
 */
export function filterUserOpenApi<T extends OpenApiDocument>(document: T): T {
  const filtered = structuredClone(document);
  const paths = filtered.paths ?? {};
  filtered.paths = Object.fromEntries(
    Object.entries(paths).filter(([path]) => isGraphqlUserPath(path)),
  );
  filtered.components ??= {};
  const securitySchemes = filtered.components.securitySchemes ?? {};
  if (securitySchemes[GRAPHQL_BEARER_SCHEME] == null) {
    securitySchemes[GRAPHQL_BEARER_SCHEME] = {
      ...GRAPHQL_BEARER_SECURITY_SCHEME,
    };
  }
  filtered.components.securitySchemes = securitySchemes;
  relaxNullableRequiredProperties(filtered);
  return filtered;
}

/**
 * `openapi-to-graphql` ignores OAS 3.0 `nullable: true` and marks every
 * `required` property non-null, so a required-but-nullable field (for example a
 * notification's optional action) becomes `String!` and fails whenever the REST
 * payload carries `null`. Treating such properties as optional at the GraphQL
 * boundary keeps the generated field nullable without rewriting the schema.
 */
function relaxNullableRequiredProperties(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) relaxNullableRequiredProperties(item);
    return;
  }
  if (node == null || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  const properties = record['properties'];
  const required = record['required'];
  if (
    properties != null &&
    typeof properties === 'object' &&
    !Array.isArray(properties) &&
    Array.isArray(required)
  ) {
    const propertyMap = properties as Record<string, unknown>;
    const kept = required.filter((name) => {
      if (typeof name !== 'string') return false;
      const property = propertyMap[name];
      return !(
        property != null &&
        typeof property === 'object' &&
        (property as Record<string, unknown>)['nullable'] === true
      );
    });
    if (kept.length === 0) {
      delete record['required'];
    } else {
      record['required'] = kept;
    }
  }
  for (const value of Object.values(record)) {
    relaxNullableRequiredProperties(value);
  }
}

export function collectFilteredOperationIds(
  document: OpenApiDocument,
): string[] {
  const ids: string[] = [];
  const paths = document.paths ?? {};
  for (const pathItem of Object.values(paths)) {
    if (pathItem == null || typeof pathItem !== 'object') continue;
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const operation = (pathItem as Record<string, unknown>)[method];
      if (operation == null || typeof operation !== 'object') continue;
      const operationId = (operation as Record<string, unknown>)['operationId'];
      if (typeof operationId === 'string') ids.push(operationId);
    }
  }
  return ids;
}
