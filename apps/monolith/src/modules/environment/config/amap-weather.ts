/**
 * Pure parsing for Amap's reverse-geocode and weather REST responses.
 *
 * Kept separate from the HTTP client so shape validation (status / adcode /
 * numeric readings / Beijing-time report timestamp) is unit-testable without
 * network or Nest. Amap marks success with `status: "1"`; everything else is
 * an unusable response and maps to `null` so the caller falls back to the
 * bundled static reference snapshot.
 */

export interface AmapReverseGeocodeResult {
  adcode: string;
  city: string | null;
}

export interface AmapWeatherObservation {
  temperatureCelsius: number;
  humidityPercent: number;
  city: string | null;
  /** ISO-8601 UTC string derived from Amap's `reporttime` (+08:00). */
  updatedAt: string | null;
}

/** Amap reports temperature in Celsius across a wide but finite range. */
const MIN_TEMPERATURE_CELSIUS = -100;
const MAX_TEMPERATURE_CELSIUS = 80;
const MIN_HUMIDITY_PERCENT = 0;
const MAX_HUMIDITY_PERCENT = 100;

/** Amap's `reporttime` is Beijing local time without a timezone suffix. */
const AMAP_REPORT_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const BEIJING_UTC_OFFSET_HOURS = 8;

function asPlainRecord(raw: unknown): Record<string, unknown> | null {
  return raw != null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function isAmapSuccess(record: Record<string, unknown>): boolean {
  return record['status'] === '1' || record['status'] === 1;
}

function nonEmptyString(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
}

/**
 * Amap returns `[]` for missing fields in some responses, so city extraction
 * accepts only a non-empty string and lets the caller choose a fallback.
 */
function readRegeoCity(component: Record<string, unknown>): string | null {
  return (
    nonEmptyString(component['city']) ??
    nonEmptyString(component['province']) ??
    null
  );
}

export function parseAmapRegeoResponse(
  payload: unknown,
): AmapReverseGeocodeResult | null {
  const record = asPlainRecord(payload);
  if (record == null || !isAmapSuccess(record)) {
    return null;
  }

  const regeocode = asPlainRecord(record['regeocode']);
  const component = asPlainRecord(regeocode?.['addressComponent']);
  if (component == null) {
    return null;
  }

  const adcode = nonEmptyString(component['adcode']);
  if (adcode == null) {
    return null;
  }

  return { adcode, city: readRegeoCity(component) };
}

function parseFiniteNumber(
  raw: unknown,
  min: number,
  max: number,
): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= min && raw <= max ? raw : null;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.trim());
    return Number.isFinite(parsed) && parsed >= min && parsed <= max
      ? parsed
      : null;
  }
  return null;
}

/**
 * Converts Amap's Beijing-time `reporttime` to an ISO-8601 UTC timestamp.
 * Unparseable values return `null`; the service then uses the observation
 * time rather than presenting an invented provider timestamp.
 */
export function parseAmapReportTime(raw: unknown): string | null {
  const text = nonEmptyString(raw);
  if (text == null) {
    return null;
  }

  const match = AMAP_REPORT_TIME_PATTERN.exec(text);
  if (match == null) {
    return null;
  }

  const [, year, month, day, hour, minute, second] = match;
  const utcMs = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour) - BEIJING_UTC_OFFSET_HOURS,
    Number(minute),
    Number(second),
  );
  if (!Number.isFinite(utcMs)) {
    return null;
  }
  return new Date(utcMs).toISOString();
}

export function parseAmapWeatherResponse(
  payload: unknown,
  fallbackCity: string | null = null,
): AmapWeatherObservation | null {
  const record = asPlainRecord(payload);
  if (record == null || !isAmapSuccess(record)) {
    return null;
  }

  const lives = record['lives'];
  if (!Array.isArray(lives) || lives.length === 0) {
    return null;
  }

  const live = asPlainRecord(lives[0]);
  if (live == null) {
    return null;
  }

  const temperatureCelsius = parseFiniteNumber(
    live['temperature_float'] ?? live['temperature'],
    MIN_TEMPERATURE_CELSIUS,
    MAX_TEMPERATURE_CELSIUS,
  );
  const humidityPercent = parseFiniteNumber(
    live['humidity_float'] ?? live['humidity'],
    MIN_HUMIDITY_PERCENT,
    MAX_HUMIDITY_PERCENT,
  );
  if (temperatureCelsius == null || humidityPercent == null) {
    return null;
  }

  return {
    temperatureCelsius,
    humidityPercent,
    city: nonEmptyString(live['city']) ?? fallbackCity,
    updatedAt: parseAmapReportTime(live['reporttime']),
  };
}
