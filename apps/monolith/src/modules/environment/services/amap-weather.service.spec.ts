import type { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../../config/env/env-keys.enum.js';
import { AmapWeatherService } from './amap-weather.service.js';

function makeConfigService(
  values: Partial<Record<EnvKey, string | number>>,
): ConfigService {
  return {
    get: vi.fn((key: EnvKey) => values[key]),
  } as unknown as ConfigService;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const LOCATION = { lat: 31.2304, lon: 121.4737 };

const REGEO_OK = {
  status: '1',
  regeocode: {
    addressComponent: { adcode: '310000', city: '上海市', province: '上海市' },
  },
};

const WEATHER_OK = {
  status: '1',
  lives: [
    {
      city: '上海市',
      temperature: '18',
      humidity: '72',
      reporttime: '2026-12-19 13:00:00',
    },
  ],
};

describe('AmapWeatherService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null without calling fetch when disabled', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const service = new AmapWeatherService(
      makeConfigService({
        [EnvKey.AMAP_WEATHER_ENABLED]: 'false',
        [EnvKey.AMAP_WEATHER_KEY]: 'key-1',
      }),
    );

    await expect(service.getObservation(LOCATION)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null without calling fetch when the key is missing', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const service = new AmapWeatherService(
      makeConfigService({
        [EnvKey.AMAP_WEATHER_ENABLED]: 'true',
        [EnvKey.AMAP_WEATHER_KEY]: '   ',
      }),
    );

    await expect(service.getObservation(LOCATION)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reverse geocodes then reads the live weather observation', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(REGEO_OK))
      .mockResolvedValueOnce(jsonResponse(WEATHER_OK));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AmapWeatherService(
      makeConfigService({
        [EnvKey.AMAP_WEATHER_ENABLED]: 'true',
        [EnvKey.AMAP_WEATHER_KEY]: 'test-key',
        [EnvKey.AMAP_WEATHER_TIMEOUT_MS]: 2500,
      }),
    );

    await expect(service.getObservation(LOCATION)).resolves.toEqual({
      temperatureCelsius: 18,
      humidityPercent: 72,
      city: '上海市',
      updatedAt: '2026-12-19T05:00:00.000Z',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const geocodeUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(geocodeUrl.origin).toBe('https://restapi.amap.com');
    expect(geocodeUrl.pathname).toBe('/v3/geocode/regeo');
    expect(geocodeUrl.searchParams.get('location')).toBe('121.4737,31.2304');
    expect(geocodeUrl.searchParams.get('key')).toBe('test-key');
    const weatherUrl = new URL(String(fetchMock.mock.calls[1]?.[0]));
    expect(weatherUrl.pathname).toBe('/v3/weather/weatherInfo');
    expect(weatherUrl.searchParams.get('city')).toBe('310000');
    expect(weatherUrl.searchParams.get('extensions')).toBe('base');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('caches successful observations by rounded coordinates', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(REGEO_OK))
      .mockResolvedValueOnce(jsonResponse(WEATHER_OK));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AmapWeatherService(
      makeConfigService({
        [EnvKey.AMAP_WEATHER_ENABLED]: 'true',
        [EnvKey.AMAP_WEATHER_KEY]: 'test-key',
      }),
    );

    const first = await service.getObservation(LOCATION);
    const second = await service.getObservation({
      lat: 31.231,
      lon: 121.474,
    });

    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns null on upstream HTTP failure or rejected fetch', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('nope', { status: 503 }))
      .mockResolvedValueOnce(jsonResponse(REGEO_OK))
      .mockRejectedValueOnce(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AmapWeatherService(
      makeConfigService({
        [EnvKey.AMAP_WEATHER_ENABLED]: 'true',
        [EnvKey.AMAP_WEATHER_KEY]: 'test-key',
      }),
    );

    await expect(service.getObservation(LOCATION)).resolves.toBeNull();
    await expect(service.getObservation(LOCATION)).resolves.toBeNull();
  });

  it('returns null when the weather response is unusable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(REGEO_OK))
      .mockResolvedValueOnce(jsonResponse({ status: '1', lives: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AmapWeatherService(
      makeConfigService({
        [EnvKey.AMAP_WEATHER_ENABLED]: 'true',
        [EnvKey.AMAP_WEATHER_KEY]: 'test-key',
      }),
    );

    await expect(service.getObservation(LOCATION)).resolves.toBeNull();
  });
});
