import { Test, type TestingModule } from '@nestjs/testing';
import type { EnvironmentSnapshotDto } from './dto/snapshot.dto.js';
import { EnvironmentController } from './environment.controller.js';
import { EnvironmentService } from './services/snapshot.service.js';

describe('EnvironmentController', () => {
  let controller: EnvironmentController;
  let service: vi.Mocked<EnvironmentService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EnvironmentController],
      providers: [
        {
          provide: EnvironmentService,
          useValue: {
            getSnapshot: vi.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get(EnvironmentController);
    service = module.get(EnvironmentService);
  });

  it('should return an environment snapshot resource for the default request', async () => {
    const snapshot = makeSnapshot({
      regionHint: 'Global reference baseline',
    });
    service.getSnapshot.mockResolvedValue(snapshot);

    await expect(controller.getSnapshot({})).resolves.toEqual(snapshot);
    expect(service.getSnapshot).toHaveBeenCalledWith({});
  });

  it('should pass lat/lon query values to the snapshot service', async () => {
    const query = {
      lat: 31.2304,
      lon: 121.4737,
    };
    const snapshot = makeSnapshot({
      dataSource: 'live',
      regionHint: 'Shanghai',
    });
    service.getSnapshot.mockResolvedValue(snapshot);

    await expect(controller.getSnapshot(query)).resolves.toMatchObject({
      dataSource: 'live',
      regionHint: 'Shanghai',
    });
    expect(service.getSnapshot).toHaveBeenCalledWith(query);
  });
});

function makeSnapshot(
  overrides: Partial<EnvironmentSnapshotDto> = {},
): EnvironmentSnapshotDto {
  return {
    dataSource: 'static',
    updatedAt: '2026-06-06T00:00:00.000Z',
    regionHint: 'Global reference baseline',
    pollen: {
      level: 'medium',
      primaryType: 'grass',
      value: 18,
      unit: 'grains/m3',
    },
    uv: {
      index: 6,
      level: 'high',
    },
    airQuality: {
      aqi: 82,
      level: 'moderate',
      primaryPollutant: 'pm2.5',
    },
    temperature: {
      celsius: 24,
      feelsLike: 26,
    },
    humidity: {
      percent: 58,
    },
    ...overrides,
  };
}
