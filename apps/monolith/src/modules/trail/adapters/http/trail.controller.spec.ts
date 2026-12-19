import { Test, type TestingModule } from '@nestjs/testing';
import { errAsync, okAsync } from '../../../../common/result/index.js';
import type { DomainFailure } from '../../../../common/result/index.js';
import type { UserPayload } from '../../../auth/index.js';
import { TrailController } from './trail.controller.js';
import { DeleteTrail } from '../../application/use_cases/delete-trail.js';
import { GetTrail } from '../../application/use_cases/get-trail.js';
import { ListTrails } from '../../application/use_cases/list-trails.js';
import { SaveTrail } from '../../application/use_cases/save-trail.js';

const mockUser: UserPayload = {
  sub: 'user-1',
  email: 'test@example.com',
  status: 'active',
};

const trailView = {
  recordId: 'rec-1',
  points: [
    {
      lat: 39.9,
      lng: 116.4,
      timestamp: '2026-06-04T08:00:00.000Z',
      altitudeM: null,
      speedMps: null,
    },
  ],
  pointCount: 1,
  startedAt: '2026-06-04T08:00:00.000Z',
  endedAt: '2026-06-04T08:00:00.000Z',
  createdAt: '2026-06-04T08:10:00.000Z',
  updatedAt: '2026-06-04T08:10:00.000Z',
};

describe('TrailController', () => {
  let controller: TrailController;
  let save: { execute: ReturnType<typeof vi.fn> };
  let get: { execute: ReturnType<typeof vi.fn> };
  let remove: { execute: ReturnType<typeof vi.fn> };
  let list: { execute: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    save = { execute: vi.fn(() => okAsync(trailView)) };
    get = { execute: vi.fn(() => okAsync(trailView)) };
    remove = { execute: vi.fn(() => okAsync(undefined)) };
    list = {
      execute: vi.fn(() =>
        okAsync({
          items: [
            {
              recordId: 'rec-1',
              occurredAt: '2026-06-04',
              pointCount: 1,
              startedAt: trailView.startedAt,
              endedAt: trailView.endedAt,
              updatedAt: trailView.updatedAt,
            },
          ],
          total: 1,
        }),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TrailController],
      providers: [
        { provide: SaveTrail, useValue: save },
        { provide: GetTrail, useValue: get },
        { provide: DeleteTrail, useValue: remove },
        { provide: ListTrails, useValue: list },
      ],
    }).compile();
    controller = module.get(TrailController);
  });

  it('lists trails with the query parameters', async () => {
    const result = await controller.list(mockUser, {
      from: '2026-06-01',
      to: '2026-06-30',
      limit: 10,
    });

    expect(list.execute).toHaveBeenCalledWith(
      'user-1',
      '2026-06-01',
      '2026-06-30',
      10,
    );
    expect(result).toMatchObject({ total: 1 });
  });

  it('gets and saves a trail for the current user', async () => {
    await controller.get(mockUser, 'rec-1');
    expect(get.execute).toHaveBeenCalledWith('user-1', 'rec-1');

    await controller.save(mockUser, 'rec-1', {
      points: [
        {
          lat: 39.9,
          lng: 116.4,
          timestamp: '2026-06-04T08:00:00.000Z',
        },
      ],
    });
    expect(save.execute).toHaveBeenCalledWith('user-1', 'rec-1', {
      points: [
        {
          lat: 39.9,
          lng: 116.4,
          timestamp: '2026-06-04T08:00:00.000Z',
        },
      ],
    });
  });

  it('deletes a trail and folds failures into DomainFailureException', async () => {
    await controller.delete(mockUser, 'rec-1');
    expect(remove.execute).toHaveBeenCalledWith('user-1', 'rec-1');

    const notFound: DomainFailure = {
      _tag: 'DomainFailure',
      kind: 'not_found',
      code: 'RESOURCE_NOT_FOUND',
    };
    get.execute.mockReturnValueOnce(errAsync(notFound));
    await expect(controller.get(mockUser, 'rec-missing')).rejects.toMatchObject(
      {
        failure: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
      },
    );
  });
});
