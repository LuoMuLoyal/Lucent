/**
 * Persistence: `LayoutRepository` on top of `Layout`.
 *
 * ## Why the unique constraint is the concurrency backstop
 *
 * The use case settles `ifVersion` against the row it just read, but two
 * requests can both read version 3 and both decide to write 4. The database
 * cannot stop that (both are valid updates to the same row), *except* on the
 * first write for a surface: there the `(userId, surface)` unique constraint
 * turns the loser's `create` into a unique violation.
 *
 * That unique violation is mapped to `LAYOUT_VERSION_CONFLICT` rather than the
 * generic `RESOURCE_CONFLICT` — from the client's point of view it means
 * exactly what a version mismatch means: someone else got there first, re-read
 * and retry.
 *
 * ## Prisma types stay here
 *
 * The domain sees `LayoutState` / `LayoutWrite`; stored JSON never crosses the
 * port boundary. That is what lets the aggregate be unit-tested with
 * hand-built values (ADR-0024 §4).
 */

import { Injectable } from '@nestjs/common';

import { mapPrismaKnownRequestError } from '../../../../common/helpers/prisma/prisma-result.utils.js';
import { createDomainFailure } from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/index.js';
import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import type { Layout } from '../../../../common/contracts/prisma.js';
import type { LayoutPayload, LayoutState } from '../../domain/layout/layout.js';
import { LayoutRepository } from '../../domain/layout/layouts.js';
import type { LayoutWrite } from '../../domain/layout/layouts.js';
import type { LayoutSurface } from '../../domain/layout/surface.js';

type LayoutRow = Pick<
  Layout,
  'surface' | 'version' | 'schemaVersion' | 'payload' | 'updatedAt'
>;

const LAYOUT_SELECT = [
  'surface',
  'version',
  'schemaVersion',
  'payload',
  'updatedAt',
] as const;

@Injectable()
export class PrismaLayouts extends LayoutRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUser(userId: string): Promise<LayoutState[]> {
    const rows = await this.prisma.orm.Layout.where({ userId })
      .select(...LAYOUT_SELECT)
      .all();
    return rows.map(toState);
  }

  async findOne(
    userId: string,
    surface: LayoutSurface,
  ): Promise<LayoutState | null> {
    const row = await this.prisma.orm.Layout.where({ userId, surface })
      .select(...LAYOUT_SELECT)
      .first();
    return row == null ? null : toState(row);
  }

  async upsert(write: LayoutWrite): Promise<LayoutState> {
    try {
      const row = await this.prisma.orm.Layout.select(...LAYOUT_SELECT).upsert({
        conflictOn: ['userId', 'surface'],
        create: {
          userId: write.userId,
          surface: write.surface,
          version: write.version,
          schemaVersion: write.schemaVersion,
          payload: toJsonValue(write.payload),
        },
        update: {
          version: write.version,
          schemaVersion: write.schemaVersion,
          payload: toJsonValue(write.payload),
        },
      });
      return toState(row);
    } catch (error) {
      // Two first writes racing for the same (userId, surface): the loser hits
      // the unique constraint. That is a version conflict from the client's
      // perspective, not a generic resource conflict.
      if (isUniqueConflict(error)) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'conflict',
            code: 'LAYOUT_VERSION_CONFLICT',
            cause: error,
          }),
        );
      }
      const failure = mapPrismaKnownRequestError(error);
      if (failure != null) {
        throw new DomainFailureException(failure);
      }
      throw error;
    }
  }
}

function isUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return code === '23505' || sqlState === '23505';
}

/**
 * Maps a stored row to the domain value.
 *
 * The `surface` column is a plain string in the database, so it may hold a
 * value this build does not know (a newer client wrote it, or the row predates
 * a rename). Such rows are dropped at read time by the use case rather than
 * guessed here — `fromRow` keeps the raw string and lets the caller decide.
 */
function toState(row: LayoutRow): LayoutState {
  return {
    surface: row.surface as LayoutSurface,
    version: row.version,
    schemaVersion: row.schemaVersion,
    payload: asPayload(row.payload),
    updatedAt: row.updatedAt,
  };
}

/**
 * Stored JSON is already the domain's opaque payload type.
 *
 * No narrowing happens here on purpose: the server does not know whether a
 * given surface's document is an object (page layouts) or an array
 * (`tab`), and deciding would mean teaching storage about layout
 * semantics. The column is `jsonb NOT NULL`, so the only alternative is `null`,
 * which the request schema refuses — nothing to sanitise.
 */
function asPayload(value: Layout['payload']): LayoutPayload {
  return value;
}
