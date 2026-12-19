import type { AmapWeatherObservation } from '../config/amap-weather.js';
import type { AmapWeatherService } from './amap-weather.service.js';
import { EnvironmentService } from './snapshot.service.js';

function makeAmapWeather(
  observation: AmapWeatherObservation | null = null,
): vi.Mocked<Pick<AmapWeatherService, 'getObservation'>> {
  return { getObservation: vi.fn().mockResolvedValue(observation) };
}

describe('EnvironmentService', () => {
  it('returns the default static snapshot when no coordinates are provided', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({});

    expect(result).toMatchObject({
      dataSource: 'static',
      updatedAt: '2026-06-06T00:00:00.000Z',
      regionHint: 'Global reference baseline',
      pollen: {
        level: 'medium',
        primaryType: 'grass',
      },
      uv: {
        index: 6,
        level: 'high',
      },
      airQuality: {
        level: 'moderate',
        primaryPollutant: 'pm2.5',
      },
      temperature: {
        celsius: 24,
      },
      humidity: {
        percent: 58,
      },
    });
    expect(amapWeather.getObservation).not.toHaveBeenCalled();
  });

  it('uses live weather for complete coordinates when the provider succeeds', async () => {
    const amapWeather = makeAmapWeather({
      temperatureCelsius: 18.5,
      humidityPercent: 72,
      city: 'Shanghai',
      updatedAt: '2026-12-19T05:00:00.000Z',
    });
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({
      lat: 31.2304,
      lon: 121.4737,
    });

    expect(amapWeather.getObservation).toHaveBeenCalledWith({
      lat: 31.2304,
      lon: 121.4737,
    });
    expect(result).toMatchObject({
      dataSource: 'live',
      updatedAt: '2026-12-19T05:00:00.000Z',
      regionHint: 'Shanghai',
      temperature: { celsius: 18.5, feelsLike: 18.5 },
      humidity: { percent: 72 },
      // Not provided by Amap's weather API: keep the bundled reference blocks.
      pollen: { level: 'medium', value: 22 },
      uv: { index: 7, level: 'high' },
      airQuality: { aqi: 88, level: 'moderate' },
    });
  });

  it('falls back to the static region branch when live weather is unavailable', async () => {
    const amapWeather = makeAmapWeather(null);
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({
      lat: 31.2304,
      lon: 121.4737,
    });

    expect(result).toMatchObject({
      dataSource: 'static',
      regionHint: 'China temperate latitude band',
      temperature: { celsius: 25, feelsLike: 28 },
      humidity: { percent: 64 },
    });
  });

  it('uses observation time when the provider report time is missing', async () => {
    const amapWeather = makeAmapWeather({
      temperatureCelsius: 20,
      humidityPercent: 50,
      city: null,
      updatedAt: null,
    });
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const before = Date.now();
    const result = await service.getSnapshot({ lat: 31, lon: 121 });
    const after = Date.now();

    expect(result.dataSource).toBe('live');
    expect(result.regionHint).toBe('China temperate latitude band');
    const updatedAtMs = Date.parse(result.updatedAt);
    expect(updatedAtMs).toBeGreaterThanOrEqual(before);
    expect(updatedAtMs).toBeLessThanOrEqual(after);
  });

  it('falls back to default when only lat is provided', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({ lat: 31.2304 });
    expect(result.regionHint).toBe('Global reference baseline');
    expect(amapWeather.getObservation).not.toHaveBeenCalled();
  });

  it('falls back to default when only lon is provided', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({ lon: 121.4737 });
    expect(result.regionHint).toBe('Global reference baseline');
    expect(amapWeather.getObservation).not.toHaveBeenCalled();
  });

  it('selects tropical band for low-latitude coordinates', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({ lat: 10, lon: 100 });
    expect(result.regionHint).toBe('Tropical latitude band');
    expect(result.uv.index).toBe(10);
  });

  it('selects high-latitude band for polar coordinates', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({ lat: 60, lon: 10 });
    expect(result.regionHint).toBe('High latitude band');
    expect(result.uv.index).toBe(3);
  });

  it('selects southern mid-latitude band for southern hemisphere', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({ lat: -35, lon: 140 });
    expect(result.regionHint).toBe('Southern hemisphere latitude band');
    expect(result.pollen.level).toBe('low');
  });

  it('selects northern mid-latitude band for northern hemisphere non-China', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({ lat: 40, lon: -74 });
    expect(result.regionHint).toBe('Northern hemisphere latitude band');
    expect(result.pollen.primaryType).toBe('tree');
  });

  it('always returns dataSource as static without live observation', async () => {
    const amapWeather = makeAmapWeather();
    const service = new EnvironmentService(
      amapWeather as unknown as AmapWeatherService,
    );
    const result = await service.getSnapshot({ lat: 0, lon: 0 });
    expect(result.dataSource).toBe('static');
  });
});
