import type { JsonValue } from './contract-types.js';

/** Convert an unknown runtime value into a Json column document. */
export function toJsonValue(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJsonValue(item));
  }
  if (typeof value === 'object') {
    const object: { [key: string]: JsonValue } = {};
    for (const [key, entry] of Object.entries(value)) {
      object[key] = toJsonValue(entry);
    }
    return object;
  }
  if (typeof value === 'bigint') return value.toString();
  return null;
}

/** Convert a nullable runtime value for a nullable Json column. */
export function toJsonValueOrNull(value: unknown): JsonValue | null {
  if (value == null) return null;
  return toJsonValue(value);
}
