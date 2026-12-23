/**
 * Generates the GraphQL artifacts from the committed OpenAPI contract.
 *
 *   pnpm graphql:generate
 *
 * Outputs (committed; never hand-edit):
 * - `src/modules/graphql/infrastructure/generated/openapi-user.json` — filtered
 *   user-facing OpenAPI input that the runtime generator reads;
 * - `docs/reference/generated/schema.graphql` — exported SDL for clients,
 *   emitted straight from `openapi-to-graphql`'s schema via `printSchema`.
 *
 * `--check` exits non-zero when either artifact is stale (CI guard for
 * "OpenAPI changed without regenerating GraphQL").
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { printSchema, validateSchema } from 'graphql';

import {
  collectFilteredOperationIds,
  filterUserOpenApi,
  GRAPHQL_BASE_URL,
} from '../../src/modules/graphql/infrastructure/openapi-filter.ts';

// `openapi-to-graphql`'s ESM entry asks Node for named exports that its CJS
// `debug` dependency does not provide; loading the CJS build through require
// avoids the broken named-import path.
const require = createRequire(import.meta.url);
const { createGraphQLSchema } = require('openapi-to-graphql') as {
  createGraphQLSchema: (
    oas: unknown,
    options?: Record<string, unknown>,
  ) => Promise<{ schema: import('graphql').GraphQLSchema }>;
};

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const monolithRoot = path.resolve(thisDir, '..', '..');
const repoRoot = path.resolve(monolithRoot, '..', '..');

const openApiSourcePath = path.join(
  repoRoot,
  'docs',
  'reference',
  'generated',
  'openapi.json',
);
const generatedDir = path.join(
  monolithRoot,
  'src',
  'modules',
  'graphql',
  'infrastructure',
  'generated',
);
const filteredOpenApiPath = path.join(generatedDir, 'openapi-user.json');
const sdlPath = path.join(
  repoRoot,
  'docs',
  'reference',
  'generated',
  'schema.graphql',
);

const CHECK_ONLY = process.argv.includes('--check');

async function main(): Promise<void> {
  const sourceDocument = JSON.parse(
    readFileSync(openApiSourcePath, 'utf8'),
  ) as Record<string, unknown>;
  const filtered = filterUserOpenApi(sourceDocument);
  const operationIds = collectFilteredOperationIds(filtered);

  const { schema } = await createGraphQLSchema(filtered, {
    baseUrl: GRAPHQL_BASE_URL,
    operationIdFieldNames: true,
    viewer: false,
    fillEmptyResponses: true,
    equivalentToMessages: false,
    // Filled per request by the runtime adapter.
    fetch: async () =>
      new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });

  const validationErrors = validateSchema(schema);
  if (validationErrors.length > 0) {
    throw new Error(
      `Generated GraphQL schema is invalid: ${validationErrors
        .map((error) => error.message)
        .join('; ')}`,
    );
  }

  const exposedFields = new Set<string>([
    ...Object.keys(schema.getQueryType()?.getFields() ?? {}),
    ...Object.keys(schema.getMutationType()?.getFields() ?? {}),
  ]);
  const missingOperations = operationIds.filter((id) => !exposedFields.has(id));
  if (missingOperations.length > 0) {
    throw new Error(
      `Generated GraphQL schema is missing filtered OpenAPI operations: ${missingOperations.join(', ')}`,
    );
  }

  const filteredJson = `${JSON.stringify(filtered, null, 2)}\n`;
  const sdl = `${printSchema(schema)}\n`;

  if (CHECK_ONLY) {
    const stale: string[] = [];
    for (const [filePath, expected] of [
      [filteredOpenApiPath, filteredJson],
      [sdlPath, sdl],
    ] as const) {
      let current = '';
      try {
        current = readFileSync(filePath, 'utf8');
      } catch {
        current = '';
      }
      if (current !== expected) stale.push(path.relative(repoRoot, filePath));
    }
    if (stale.length > 0) {
      throw new Error(
        `GraphQL artifacts are stale (${stale.join(', ')}) — run 'pnpm graphql:generate' and commit the result.`,
      );
    }
    console.log('GraphQL artifacts are up to date.');
    return;
  }

  mkdirSync(generatedDir, { recursive: true });
  writeFileSync(filteredOpenApiPath, filteredJson, 'utf8');
  writeFileSync(sdlPath, sdl, 'utf8');
  console.log(
    `GraphQL generated: ${String(operationIds.length)} operations, ${String(
      Object.keys(schema.getQueryType()?.getFields() ?? {}).length,
    )} queries, ${String(
      Object.keys(schema.getMutationType()?.getFields() ?? {}).length,
    )} mutations`,
  );
  console.log(`Filtered OpenAPI: ${filteredOpenApiPath}`);
  console.log(`SDL: ${sdlPath}`);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
