import { describe, expect, it } from 'vitest';

import { assessWithRules } from './assess.js';

describe('assessWithRules', () => {
  it('accepts explicit requests', () => {
    expect(
      assessWithRules({
        admission: { admit: true, via: 'addressed', basis: 'explicit' },
        payloads: [{ kind: 'explicit_request' }],
      }),
    ).toEqual({ decision: 'accept', reason: 'explicit_request' });
  });

  it('accepts reminder-due observations', () => {
    expect(
      assessWithRules({
        admission: { admit: true, via: 'admission', basis: 'observation' },
        payloads: [
          {
            kind: 'observation',
            reminderId: 'rem-1',
            scheduledFor: '2026-12-16T01:00:00.000Z',
          },
        ],
      }),
    ).toEqual({ decision: 'accept', reason: 'reminder_due' });
  });

  it('ignores other observations', () => {
    expect(
      assessWithRules({
        admission: { admit: true, via: 'admission', basis: 'observation' },
        payloads: [{ kind: 'observation', note: 'generic' }],
      }),
    ).toEqual({ decision: 'ignore', reason: 'observation_silent' });
  });
});
