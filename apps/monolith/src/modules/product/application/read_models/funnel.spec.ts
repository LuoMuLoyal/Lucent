import { describe, expect, it } from 'vitest';

import { funnelDataSchema, type FunnelData } from './funnel.js';

/**
 * 漏斗响应形状只有这一份定义（zod schema 推导类型）；应用层用例与 HTTP
 * 适配器都 import 它。这里锁定 schema 运行时仍接受应用层能产出的完整样例。
 */
describe('funnel 读模型 schema', () => {
  it('一份完整样例能通过 schema 校验并赋给应用层类型', () => {
    const sample = {
      daily: [
        {
          date: '2026-10-25',
          eventStarted: 5,
          suggestionImpression: 9,
          suggestionActioned: 3,
          eventEndedOrOutcome: 2,
          reviewOpened: 4,
        },
      ],
      optional: {
        visitSummaryPreviewed: 1,
        visitSummaryExported: 1,
        visitSummaryShareCreated: 0,
        visitSummaryShareOpened: 0,
      },
      totals: {
        eventStarted: 5,
        suggestionImpression: 9,
        suggestionActioned: 3,
        eventEndedOrOutcome: 2,
        reviewOpened: 4,
      },
      window: {
        dateFrom: '2026-10-25',
        dateTo: '2026-10-25',
        generatedAt: '2026-10-25T00:00:00.000Z',
        detailsSuppressed: true,
      },
    };

    const parsed: FunnelData = funnelDataSchema.parse(sample);
    expect(parsed.totals.eventStarted).toBe(5);
    expect(parsed.window.detailsSuppressed).toBe(true);
  });
});
