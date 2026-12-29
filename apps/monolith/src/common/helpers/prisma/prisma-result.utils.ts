import { createDomainFailure, fromPromise } from '../../result/index.js';
import type { DomainFailure, ResultAsync } from '../../result/index.js';

/**
 * Maps a known Prisma Client request error to a domain failure.
 *
 * Currently recognised codes:
 * - SQLSTATE `23505` unique constraint -> `RESOURCE_CONFLICT`
 * - `ORM.MUTATION_ROW_MISSING` -> `RESOURCE_NOT_FOUND`
 *
 * The original Prisma error is attached as `cause` so logs/OTel keep the
 * root cause; `cause` never enters Problem Details.
 *
 * Unknown errors are left unmapped so callers can re-throw them as
 * infrastructure/programming errors rather than masking them as 4xx.
 */
export function mapPrismaKnownRequestError(
  error: unknown,
): DomainFailure | undefined {
  const sqlState = readSqlState(error);
  if (sqlState === '23505') {
    return createDomainFailure({
      kind: 'conflict',
      code: 'RESOURCE_CONFLICT',
      cause: error,
    });
  }
  if (readErrorCode(error) === 'ORM.MUTATION_ROW_MISSING') {
    return createDomainFailure({
      kind: 'not_found',
      code: 'RESOURCE_NOT_FOUND',
      cause: error,
    });
  }
  return undefined;
}

function readSqlState(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('sqlState' in error)) {
    return undefined;
  }
  const sqlState = error.sqlState;
  return typeof sqlState === 'string' ? sqlState : undefined;
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Lifts a Prisma promise into a `ResultAsync<T, DomainFailure>`.
 *
 * Known request errors are converted to recoverable domain failures; any other
 * rejection (connection loss, transaction/serialization errors, programming
 * mistakes) is re-thrown so it reaches the global exception filter and
 * observability stack unchanged.
 */
export function fromPrismaResult<T>(
  promise: Promise<T>,
): ResultAsync<T, DomainFailure> {
  return fromPromise(promise, (error) => {
    const failure = mapPrismaKnownRequestError(error);
    if (failure) return failure;
    throw error;
  });
}
