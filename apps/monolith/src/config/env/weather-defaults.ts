/**
 * Defaults for the live weather source behind `GET /environment/snapshot`.
 *
 * Shared by the env schema and the client fallback so the timeout is declared
 * once. The API base URL is a vendor constant, not deployment configuration.
 */
export const AMAP_WEATHER_DEFAULT_TIMEOUT_MS = 4000;

/** Amap Web Service API origin (REST). */
export const AMAP_WEATHER_API_BASE_URL = 'https://restapi.amap.com';
