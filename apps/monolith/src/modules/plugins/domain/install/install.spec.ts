import { describe, expect, it } from 'vitest';

import {
  nextRevision,
  validateRevisionPrecondition,
  validateSaveRequest,
} from './install.js';

describe('validateSaveRequest', () => {
  it('rejects unknown plugins', () => {
    const failure = validateSaveRequest(
      {
        pluginId: 'other.x',
        version: '1.0.0',
        enabled: true,
        ifVersion: null,
      },
      { knownPlugin: false },
    );
    expect(failure?.code).toBe('PLUGIN_UNKNOWN');
  });

  it('allows disabling any known plugin', () => {
    const failure = validateSaveRequest(
      {
        pluginId: 'luminous.ocr',
        version: '1.0.0',
        enabled: false,
        ifVersion: null,
      },
      { knownPlugin: true },
    );
    expect(failure).toBeNull();
  });
});

describe('validateRevisionPrecondition', () => {
  it('accepts null ifVersion', () => {
    expect(validateRevisionPrecondition(null, null)).toBeNull();
  });

  it('conflicts when revision mismatches', () => {
    const failure = validateRevisionPrecondition(
      {
        pluginId: 'luminous.ocr',
        version: '1.0.0',
        enabled: true,
        revision: 2,
        updatedAt: new Date(),
      },
      1,
    );
    expect(failure?.code).toBe('PLUGIN_REVISION_CONFLICT');
  });
});

describe('nextRevision', () => {
  it('starts at 1', () => {
    expect(nextRevision(null)).toBe(1);
  });
});
