import type { JsonValue } from './contract-types.js';

/**
 * Convert an unknown runtime value into a Json column document.
 *
 * Mirrors JSON serialization semantics that callers relied on before Prisma 8:
 * Dates become ISO strings, `undefined` object properties are omitted (and
 * `undefined` array items become `null`), `bigint` becomes decimal text, and
 * non-finite numbers become `null`. Circular structures are rejected instead
 * of silently truncating.
 */
export function toJsonValue(value: unknown): JsonValue {
  const converted = convert(value, new WeakSet());
  return converted === undefined ? null : converted;
}

/** Convert a nullable runtime value for a nullable Json column. */
export function toJsonValueOrNull(value: unknown): JsonValue | null {
  if (value == null) return null;
  return toJsonValue(value);
}

function convert(value: unknown, seen: WeakSet<object>): JsonValue | undefined {
  if (value === null || value === undefined)
    return value === null ? null : undefined;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw new TypeError('Converting circular structure to JSON');
    }
    seen.add(value);
    try {
      return value.map((item) => convert(item, seen) ?? null);
    } finally {
      seen.delete(value);
    }
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      throw new TypeError('Converting circular structure to JSON');
    }
    const toJSON = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === 'function') {
      seen.add(value);
      try {
        return convert((toJSON as () => unknown).call(value), seen);
      } finally {
        seen.delete(value);
      }
    }
    seen.add(value);
    try {
      const object: { [key: string]: JsonValue } = {};
      for (const [key, entry] of Object.entries(value)) {
        const converted = convert(entry, seen);
        if (converted !== undefined) {
          object[key] = converted;
        }
      }
      return object;
    } finally {
      seen.delete(value);
    }
  }
  return undefined;
}
