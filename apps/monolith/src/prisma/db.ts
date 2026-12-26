/**
 * Prisma ORM 8 PostgreSQL client factory.
 *
 * The emitted contract lives in `generated/prisma8/` (gitignored, produced by
 * `pnpm prisma:emit`). Callers pass an owned `pg.Pool` so Lucent keeps the
 * same connection budget and `statement_timeout` as the Prisma 7 adapter.
 */
import postgres, { type PostgresClient } from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { SqlMiddleware } from '@prisma/orm-postgres/family-runtime';
import type { Pool } from 'pg';
import type { Contract } from '../../generated/prisma8/contract.d.js';
import contractJson from '../../generated/prisma8/contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

export type LucentDb = PostgresClient<Contract>;

export type CreateLucentDbOptions = {
  pool: Pool;
  middleware?: readonly SqlMiddleware[];
  log?: {
    info: (message: string) => void;
    warn: (message: string) => void;
    error: (message: string) => void;
  };
};

export function createLucentDb(options: CreateLucentDbOptions): LucentDb {
  return postgres({
    contract,
    pg: options.pool,
    ...(options.middleware !== undefined
      ? { middleware: [...options.middleware] }
      : {}),
    ...(options.log !== undefined ? { log: options.log } : {}),
  });
}

/** Readiness probe: `SELECT 1` through the Prisma 8 raw-SQL lane. */
export async function querySelectOne(db: LucentDb): Promise<void> {
  const plan = db.raw.sql`SELECT 1 AS ok`
    .returnsRow({ ok: 'pg/int4@1' })
    .build();
  await db.query(plan);
}

/** Catalog probe for `vector` / `pg_trgm` / `zhparser`. */
export async function queryInstalledExtensions(
  db: LucentDb,
): Promise<ReadonlyArray<{ extname: string }>> {
  const plan = db.raw.sql`
        SELECT extname
          FROM pg_extension
         WHERE extname IN ('vector', 'pg_trgm', 'zhparser')
      `
    .returnsRow({ extname: 'pg/text@1' })
    .build();
  return await db.query(plan);
}
