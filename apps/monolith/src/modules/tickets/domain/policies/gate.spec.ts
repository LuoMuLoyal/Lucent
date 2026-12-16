import { describe, expect, it } from 'vitest';

import {
  DEFAULT_GATE_POLICY,
  gateFollowup,
  gateTrigger,
  inQuietHours,
} from './gate.js';

describe('gateTrigger', () => {
  it('admits explicit requests even when proactive is off', () => {
    const result = gateTrigger({
      policy: DEFAULT_GATE_POLICY,
      payload: { kind: 'explicit_request' },
      localHour: null,
      threadAcceptedRecently: false,
    });
    expect(result).toEqual({
      admit: true,
      via: 'addressed',
      basis: 'explicit',
    });
  });

  it('filters observations when proactive is disabled', () => {
    const result = gateTrigger({
      policy: DEFAULT_GATE_POLICY,
      payload: { kind: 'observation' },
      localHour: null,
      threadAcceptedRecently: false,
    });
    expect(result).toEqual({ admit: false, reason: 'proactive_disabled' });
  });

  it('filters during quiet hours', () => {
    const result = gateTrigger({
      policy: {
        ...DEFAULT_GATE_POLICY,
        proactiveEnabled: true,
        quietStartHour: 22,
        quietEndHour: 7,
      },
      payload: { kind: 'observation' },
      localHour: 23,
      threadAcceptedRecently: false,
    });
    expect(result).toEqual({ admit: false, reason: 'quiet_hours' });
  });

  it('filters on cooldown', () => {
    const result = gateTrigger({
      policy: { ...DEFAULT_GATE_POLICY, proactiveEnabled: true },
      payload: { kind: 'observation' },
      localHour: 12,
      threadAcceptedRecently: true,
    });
    expect(result).toEqual({ admit: false, reason: 'cooldown' });
  });
});

describe('inQuietHours', () => {
  it('handles overnight windows', () => {
    expect(inQuietHours(23, 22, 7)).toBe(true);
    expect(inQuietHours(6, 22, 7)).toBe(true);
    expect(inQuietHours(8, 22, 7)).toBe(false);
  });
});

describe('gateFollowup', () => {
  it('filters when proactive is off', () => {
    expect(
      gateFollowup({
        policy: DEFAULT_GATE_POLICY,
        localHour: 12,
      }),
    ).toEqual({ admit: false, reason: 'proactive_disabled' });
  });

  it('admits when proactive is on and outside quiet hours', () => {
    expect(
      gateFollowup({
        policy: { ...DEFAULT_GATE_POLICY, proactiveEnabled: true },
        localHour: 12,
      }),
    ).toEqual({ admit: true });
  });
});
