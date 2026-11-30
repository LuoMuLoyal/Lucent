import { prismaQueryLabels } from './query-labels.js';

describe('prismaQueryLabels', () => {
  it('extracts the model and a lower-case operation from a SELECT', () => {
    expect(
      prismaQueryLabels(
        'SELECT "public"."records"."id" FROM "public"."records" WHERE "public"."records"."user_id" = $1',
      ),
    ).toEqual({ model: 'records', operation: 'select' });
  });

  it('treats a WITH (CTE) statement as a select', () => {
    // Prisma does not currently emit CTEs (production slow-query log: 10,444
    // `SELECT`, 0 `WITH`), but the verb map covers it so a future Prisma that
    // starts using CTEs still lands on `select` rather than `other`.
    //
    // The model comes from the first *schema-qualified* table, so a CTE alias
    // ("t", unqualified) is skipped and the real underlying table is reported —
    // which is the more useful attribution.
    expect(
      prismaQueryLabels(
        'WITH "t" AS (SELECT 1) SELECT COUNT(*) AS "_count$_all" FROM (SELECT "public"."dose_logs"."id" FROM "public"."dose_logs") AS "sub"',
      ),
    ).toEqual({ model: 'dose_logs', operation: 'select' });
  });

  it('recognises insert / update / delete', () => {
    expect(
      prismaQueryLabels('INSERT INTO "public"."users" ("id") VALUES ($1)'),
    ).toEqual({ model: 'users', operation: 'insert' });
    expect(
      prismaQueryLabels('UPDATE "public"."records" SET "title" = $1'),
    ).toEqual({ model: 'records', operation: 'update' });
    expect(
      prismaQueryLabels('DELETE FROM "public"."dose_logs" WHERE "id" = $1'),
    ).toEqual({ model: 'dose_logs', operation: 'delete' });
  });

  it('is case-insensitive about the verb', () => {
    expect(
      prismaQueryLabels('select "public"."users"."id" from "public"."users"'),
    ).toEqual({ model: 'users', operation: 'select' });
  });

  it('collapses an unknown verb to `other`', () => {
    // A hand-written raw query must never introduce unbounded label values.
    expect(prismaQueryLabels('CALL some_procedure()')).toEqual({
      model: 'other',
      operation: 'other',
    });
  });

  it('collapses a statement with no qualified table to `other`', () => {
    expect(prismaQueryLabels('SELECT 1')).toEqual({
      model: 'other',
      operation: 'select',
    });
    expect(prismaQueryLabels('')).toEqual({
      model: 'other',
      operation: 'other',
    });
  });

  it('takes the first qualified table as the statement target', () => {
    // `public` is the schema, not the model; the model is the second segment.
    expect(
      prismaQueryLabels(
        'SELECT "public"."user_profiles"."user_id" FROM "public"."user_profiles" WHERE "public"."user_profiles"."user_id" IN ($1)',
      ),
    ).toEqual({ model: 'user_profiles', operation: 'select' });
  });
});
