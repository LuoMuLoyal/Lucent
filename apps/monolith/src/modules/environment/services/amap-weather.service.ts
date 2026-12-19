import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../../config/env/env-keys.enum.js';
import {
  AMAP_WEATHER_API_BASE_URL,
  AMAP_WEATHER_DEFAULT_TIMEOUT_MS,
} from '../../../config/env/weather-defaults.js';
import {
  parseAmapRegeoResponse,
  parseAmapWeatherResponse,
  type AmapReverseGeocodeResult,
  type AmapWeatherObservation,
} from '../config/amap-weather.js';

/** Coordinate precision (~1 km) for cache keys; nearby requests share a lookup. */
const CACHE_COORDINATE_PRECISION = 2;
/** Live readings update hourly or so; keep the public endpoint off the API quota. */
const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
const WEATHER_CACHE_MAX_ENTRIES = 500;
const TIMEOUT_MIN_MS = 500;
const TIMEOUT_MAX_MS = 15_000;
const HTTP_OK_MIN = 200;
const HTTP_OK_MAX = 299;

interface WeatherCacheEntry {
  expiresAt: number;
  value: AmapWeatherObservation;
}

/**
 * Live weather client for the public environment snapshot.
 *
 * Amap's REST weather API is keyed by adcode, so a lookup first reverse
 * geocodes the coordinates and then reads the live observation. Only live
 * temperature and humidity are available from this API; the snapshot service
 * keeps the bundled reference values for pollen/UV/air quality.
 *
 * Failures return `null` instead of throwing: the snapshot endpoint is public
 * and must degrade to the static reference snapshot rather than fail. Logs
 * never include the request URL, because the vendor key travels in its query.
 */
@Injectable()
export class AmapWeatherService {
  private readonly logger = new Logger(AmapWeatherService.name);
  private readonly cache = new Map<string, WeatherCacheEntry>();

  constructor(private readonly configService: ConfigService) {}

  private readApiKey(): string | null {
    const raw =
      this.configService.get<string>(EnvKey.AMAP_WEATHER_KEY)?.trim() ?? '';
    return raw.length > 0 ? raw : null;
  }

  private readTimeoutMs(): number {
    const raw = this.configService.get<number | string>(
      EnvKey.AMAP_WEATHER_TIMEOUT_MS,
    );
    const parsed = Number(raw);
    return Number.isFinite(parsed) &&
      parsed >= TIMEOUT_MIN_MS &&
      parsed <= TIMEOUT_MAX_MS
      ? parsed
      : AMAP_WEATHER_DEFAULT_TIMEOUT_MS;
  }

  private isEnabled(): boolean {
    return (
      this.configService.get<string>(EnvKey.AMAP_WEATHER_ENABLED) === 'true'
    );
  }

  /**
   * Returns a live observation for the coordinates, or `null` when live
   * weather is disabled, not configured, or the upstream lookup failed.
   */
  async getObservation(location: {
    lat: number;
    lon: number;
  }): Promise<AmapWeatherObservation | null> {
    if (!this.isEnabled()) {
      return null;
    }
    const apiKey = this.readApiKey();
    if (apiKey == null) {
      return null;
    }

    const cacheKey = this.cacheKey(location);
    const cached = this.cache.get(cacheKey);
    if (cached != null) {
      if (cached.expiresAt > Date.now()) {
        return cached.value;
      }
      this.cache.delete(cacheKey);
    }

    const timeoutMs = this.readTimeoutMs();
    try {
      const geocode = await this.reverseGeocode(location, apiKey, timeoutMs);
      if (geocode == null) {
        return null;
      }
      const observation = await this.fetchWeather(geocode, apiKey, timeoutMs);
      if (observation == null) {
        return null;
      }
      this.cache.set(cacheKey, {
        expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
        value: observation,
      });
      this.evictOldestIfFull();
      return observation;
    } catch (error) {
      this.logger.warn(
        `Amap weather lookup failed: ${
          error instanceof Error ? error.name : 'unknown error'
        }`,
      );
      return null;
    }
  }

  private cacheKey(location: { lat: number; lon: number }): string {
    return `${location.lat.toFixed(CACHE_COORDINATE_PRECISION)},${location.lon.toFixed(CACHE_COORDINATE_PRECISION)}`;
  }

  private evictOldestIfFull(): void {
    if (this.cache.size < WEATHER_CACHE_MAX_ENTRIES) {
      return;
    }
    const oldest = this.cache.keys().next().value;
    if (oldest !== undefined) {
      this.cache.delete(oldest);
    }
  }

  private async reverseGeocode(
    location: { lat: number; lon: number },
    apiKey: string,
    timeoutMs: number,
  ): Promise<AmapReverseGeocodeResult | null> {
    const url = new URL('/v3/geocode/regeo', AMAP_WEATHER_API_BASE_URL);
    url.searchParams.set('key', apiKey);
    url.searchParams.set(
      'location',
      `${String(location.lon)},${String(location.lat)}`,
    );
    url.searchParams.set('extensions', 'base');
    url.searchParams.set('output', 'JSON');

    const payload = await this.requestJson(url, timeoutMs);
    if (payload == null) {
      return null;
    }
    const geocode = parseAmapRegeoResponse(payload);
    if (geocode == null) {
      this.logger.warn('Amap reverse geocode returned no usable adcode');
    }
    return geocode;
  }

  private async fetchWeather(
    geocode: AmapReverseGeocodeResult,
    apiKey: string,
    timeoutMs: number,
  ): Promise<AmapWeatherObservation | null> {
    const url = new URL('/v3/weather/weatherInfo', AMAP_WEATHER_API_BASE_URL);
    url.searchParams.set('key', apiKey);
    url.searchParams.set('city', geocode.adcode);
    url.searchParams.set('extensions', 'base');
    url.searchParams.set('output', 'JSON');

    const payload = await this.requestJson(url, timeoutMs);
    if (payload == null) {
      return null;
    }
    const observation = parseAmapWeatherResponse(payload, geocode.city);
    if (observation == null) {
      this.logger.warn('Amap weather API returned no usable observation');
    }
    return observation;
  }

  private async requestJson(url: URL, timeoutMs: number): Promise<unknown> {
    const response = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status < HTTP_OK_MIN || response.status > HTTP_OK_MAX) {
      this.logger.warn(
        `Amap weather request failed with HTTP ${String(response.status)}`,
      );
      return null;
    }
    return (await response.json()) as unknown;
  }
}
