/**
 * One-time adoption of an existing Prisma 7 database by the Prisma 8 contract.
 *
 * Prisma 7 databases already contain the tables, partial indexes, check
 * constraints, and trigram indexes the Prisma 8 contract now describes, but
 * they carry no Prisma 8 contract signature. `prisma db migrate` treats an
 * unsigned database as empty and tries to run the baseline, which fails on
 * existing objects.
 *
 * This script:
 *   1. fills NULL text[] columns with `{}` so tightening them to NOT NULL is
 *      data-safe;
 *   2. runs `prisma db update --no-advance-ref --yes` to align the remaining
 *      schema differences (array NOT NULL + element checks) and record the
 *      Prisma 8 contract signature.
 *
 * It refuses to run against an empty database (there `db migrate` is right).
 * Run once per existing database:
 *   pnpm --filter monolith db:adopt
 *   NODE_ENV=test pnpm --filter monolith db:adopt
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { loadEnvironment } from '../shared/env.ts';

loadEnvironment();

const APP_ROOT = path.resolve(import.meta.dirname, '..', '..');
const PRISMA_CLI = path.join(
  APP_ROOT,
  'node_modules',
  'prisma',
  'dist',
  'prisma.js',
);

/** Text[] columns the Prisma 8 contract declares NOT NULL. */
const REQUIRED_ARRAY_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['agent_evals', 'trigger_ids'],
  ['analysis_materializations', 'reason_codes'],
  ['assistant_messages', 'attachment_ids'],
  ['assistant_model_credentials', 'scopes'],
  ['assistant_model_oauth_states', 'scopes'],
  ['assistant_model_providers', 'credential_header_names'],
  ['connector_credentials', 'scopes'],
  ['user_clinic_summary_shares', 'selected_fields'],
  ['user_connectors', 'oauth_scopes'],
  ['user_suggestion_materializations', 'reason_codes'],
];

async function main(): Promise<void> {
  const connectionString = process.env['DATABASE_URL']?.trim();
  if (!connectionString) {
    console.error('DATABASE_URL is required.');
    process.exitCode = 1;
    return;
  }

  const pool = new Pool({ connectionString });
  try {
    const existing = await pool.query<{ table: string | null }>(
      `SELECT to_regclass('public.users')::text AS "table"`,
    );
    if (existing.rows[0]?.table == null) {
      console.error(
        'No existing users table found; this database is empty. Use `pnpm db:migrate` instead.',
      );
      process.exitCode = 1;
      return;
    }

    for (const [table, column] of REQUIRED_ARRAY_COLUMNS) {
      const present = await pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
         ) AS "exists"`,
        [table, column],
      );
      if (present.rows[0]?.exists !== true) continue;
      const updated = await pool.query(
        `UPDATE public."${table}" SET "${column}" = '{}' WHERE "${column}" IS NULL`,
      );
      if ((updated.rowCount ?? 0) > 0) {
        console.info(
          `Filled ${String(updated.rowCount)} NULL value(s) in ${table}.${column}.`,
        );
      }
    }
  } finally {
    await pool.end();
  }

  if (!fs.existsSync(PRISMA_CLI)) {
    console.error(
      `Prisma CLI not found at ${PRISMA_CLI}. Run pnpm install first.`,
    );
    process.exitCode = 1;
    return;
  }

  const result = spawnSync(
    process.execPath,
    [PRISMA_CLI, 'db', 'update', '--no-advance-ref', '--yes'],
    { cwd: APP_ROOT, stdio: 'inherit', env: process.env },
  );
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    return;
  }
  console.info(
    'Existing database adopted and signed for the Prisma 8 contract.',
  );
}

await main();
