import {
  REPORT_FINDING_IDS,
  REPORT_PATTERN_IDS,
  isKnownReportInsightTarget,
} from './insight-feedback.js';

describe('report insight feedback vocabulary', () => {
  it('accepts known finding and pattern ids', () => {
    expect(
      isKnownReportInsightTarget('finding', REPORT_FINDING_IDS.hydrationLow),
    ).toBe(true);
    expect(
      isKnownReportInsightTarget('pattern', REPORT_PATTERN_IDS.hydrationTrend),
    ).toBe(true);
  });

  it('rejects unknown ids and cross-target ids', () => {
    expect(isKnownReportInsightTarget('finding', 'unknown')).toBe(false);
    expect(
      isKnownReportInsightTarget('finding', REPORT_PATTERN_IDS.hydrationTrend),
    ).toBe(false);
    expect(
      isKnownReportInsightTarget('pattern', REPORT_FINDING_IDS.hydrationLow),
    ).toBe(false);
  });
});
