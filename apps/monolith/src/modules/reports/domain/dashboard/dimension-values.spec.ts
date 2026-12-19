import { parseSymptomSeverityScore } from './dimension-values.js';

describe('dimension-values', () => {
  it('maps only structured symptom severity and treats unknown as no observation', () => {
    expect(parseSymptomSeverityScore({ severity: 'mild' })).toBe(1);
    expect(parseSymptomSeverityScore({ severity: 'moderate' })).toBe(2);
    expect(parseSymptomSeverityScore({ severity: 'severe' })).toBe(3);
    expect(parseSymptomSeverityScore({ severity: 'unknown' })).toBeNull();
    expect(parseSymptomSeverityScore({ severity: 'severe-ish' })).toBeNull();
    expect(parseSymptomSeverityScore(null)).toBeNull();
  });
});
