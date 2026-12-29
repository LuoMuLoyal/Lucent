/**
 * Prisma ORM 8 middleware that records query duration and logs slow statements.
 *
 * Prisma 8 has no `$on('query')`. `beforeEncode` captures the parameterised SQL
 * for this statement; `activityEnded` reports `latencyMs`. Parameter values are
 * never logged.
 */
import type { SqlMiddleware } from '@prisma/orm-postgres/family-runtime';
import type { Logger } from '@nestjs/common';
import { getActiveTraceId } from '../common/logger/trace-context.utils.js';
import type { MetricsService } from '../common/metrics/metrics.service.js';
import { prismaQueryLabels } from './query-labels.js';

const MS_PER_SECOND = 1000;

const statementSql = Symbol('lucent.query-observer.sql');

export type QueryObserverOptions = {
  logger: Logger;
  getThresholdMs: () => number;
  metrics?: MetricsService;
};

export function createQueryObserver(
  options: QueryObserverOptions,
): SqlMiddleware {
  return {
    name: 'lucent-query-observer',
    familyId: 'sql',

    beforeEncode(plan, ctx) {
      ctx.state(statementSql)['sql'] = plan.sql;
    },

    activityEnded(_activity, result, ctx) {
      if (result.kind !== 'statement') {
        return Promise.resolve();
      }

      const sqlValue = ctx.state(statementSql)['sql'];
      const sql = typeof sqlValue === 'string' ? sqlValue : '';
      const labels = prismaQueryLabels(sql);
      const durationMs = result.latencyMs;

      options.metrics?.recordPrismaQuery(
        labels.model,
        labels.operation,
        durationMs / MS_PER_SECOND,
      );

      if (durationMs >= options.getThresholdMs()) {
        options.logger.warn(
          {
            durationMs,
            model: labels.model,
            operation: labels.operation,
            query: sql,
            traceId: getActiveTraceId(),
          },
          'Prisma query exceeded threshold (duration includes event-loop queueing)',
        );
      }

      return Promise.resolve();
    },
  };
}
