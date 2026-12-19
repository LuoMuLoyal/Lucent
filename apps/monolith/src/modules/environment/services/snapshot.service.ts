import { Injectable } from '@nestjs/common';
import type { EnvironmentSnapshotDto } from '../dto/snapshot.dto.js';
import type { EnvironmentSnapshotQueryDto } from '../dto/snapshot-query.dto.js';
import {
  type EnvironmentSnapshotLocationInput,
  getStaticEnvironmentSnapshot,
} from '../config/reference.js';
import { AmapWeatherService } from './amap-weather.service.js';

@Injectable()
export class EnvironmentService {
  constructor(private readonly amapWeather: AmapWeatherService) {}

  async getSnapshot(
    query: EnvironmentSnapshotQueryDto,
  ): Promise<EnvironmentSnapshotDto> {
    const location: EnvironmentSnapshotLocationInput = {};

    if (query.lat !== undefined) {
      location.lat = query.lat;
    }
    if (query.lon !== undefined) {
      location.lon = query.lon;
    }

    const fallback = getStaticEnvironmentSnapshot(location);
    if (location.lat === undefined || location.lon === undefined) {
      return fallback;
    }

    const observation = await this.amapWeather.getObservation({
      lat: location.lat,
      lon: location.lon,
    });
    if (observation == null) {
      return fallback;
    }

    return {
      ...fallback,
      dataSource: 'live',
      updatedAt: observation.updatedAt ?? new Date().toISOString(),
      regionHint: observation.city ?? fallback.regionHint,
      // Amap's weather API exposes temperature and humidity only. Feels-like
      // has no provider field, and pollen/UV/air quality are not in that API;
      // those keep the bundled reference values.
      temperature: {
        celsius: observation.temperatureCelsius,
        feelsLike: observation.temperatureCelsius,
      },
      humidity: { percent: observation.humidityPercent },
    };
  }
}
