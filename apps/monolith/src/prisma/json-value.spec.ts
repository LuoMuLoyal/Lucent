import { describe, expect, it } from 'vitest';
import { toJsonValue, toJsonValueOrNull } from './json-value.js';

describe('toJsonValue', () => {
  it('serializes dates as ISO strings instead of empty objects', () => {
    expect(toJsonValue({ at: new Date('2026-12-26T01:02:03.000Z') })).toEqual({
      at: '2026-12-26T01:02:03.000Z',
    });
    expect(toJsonValue(new Date('invalid'))).toBeNull();
  });

  it('omits undefined object properties and nulls undefined array items', () => {
    expect(
      toJsonValue({ keep: 1, drop: undefined, nested: { a: undefined } }),
    ).toEqual({
      keep: 1,
      nested: {},
    });
    expect(toJsonValue([1, undefined, 2])).toEqual([1, null, 2]);
  });

  it('converts bigint and non-finite numbers', () => {
    expect(toJsonValue({ id: 42n, nan: Number.NaN, inf: Infinity })).toEqual({
      id: '42',
      nan: null,
      inf: null,
    });
  });

  it('uses toJSON when an object provides it', () => {
    expect(toJsonValue({ toJSON: () => ({ ok: true }) })).toEqual({ ok: true });
  });

  it('rejects circular structures', () => {
    const value: Record<string, unknown> = {};
    value['self'] = value;
    expect(() => toJsonValue(value)).toThrow(TypeError);
  });

  it('returns null for null and undefined nullable inputs', () => {
    expect(toJsonValueOrNull(null)).toBeNull();
    expect(toJsonValueOrNull(undefined)).toBeNull();
    expect(toJsonValueOrNull('x')).toBe('x');
  });
});
