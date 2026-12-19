import { Test, type TestingModule } from '@nestjs/testing';
import {
  DailyRecordReaderPort,
  type DailyRecordSummaryFact,
} from '../../../record/index.js';
import { TrailRecordLink } from '../services/trail-record-link.js';
import { Trails, type TrailData } from '../../domain/trail/trails.js';
import { DeleteTrail } from './delete-trail.js';
import { GetTrail } from './get-trail.js';
import { ListTrails } from './list-trails.js';
import { SaveTrail } from './save-trail.js';

const userId = 'user-1';
const recordId = 'rec-activity';

function recordFact(
  overrides: Partial<DailyRecordSummaryFact> = {},
): DailyRecordSummaryFact {
  return {
    id: recordId,
    kind: 'activity',
    occurredAt: new Date('2026-06-04T00:00:00.000Z'),
    occurredTime: null,
    title: null,
    value: '100',
    unit: 'steps',
    note: null,
    payload: { activityType: 'steps', value: 100, unit: 'steps' },
    attachmentCount: 0,
    createdAt: new Date('2026-06-04T08:10:00.000Z'),
    ...overrides,
  };
}

const trailData: TrailData = {
  recordId,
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
  startedAt: new Date('2026-06-04T08:00:00.000Z'),
  endedAt: new Date('2026-06-04T08:00:00.000Z'),
  createdAt: new Date('2026-06-04T08:10:00.000Z'),
  updatedAt: new Date('2026-06-04T08:10:00.000Z'),
};

describe('trail use cases', () => {
  let currentRecord: DailyRecordSummaryFact | null;
  let trails: {
    upsert: ReturnType<typeof vi.fn>;
    findByRecord: ReturnType<typeof vi.fn>;
    deleteByRecord: ReturnType<typeof vi.fn>;
    listByDateRange: ReturnType<typeof vi.fn>;
  };
  let testingModule: TestingModule;

  beforeEach(async () => {
    currentRecord = recordFact();
    trails = {
      upsert: vi.fn(() => Promise.resolve(trailData)),
      findByRecord: vi.fn(() => Promise.resolve(trailData)),
      deleteByRecord: vi.fn(() => Promise.resolve(undefined)),
      listByDateRange: vi.fn(() =>
        Promise.resolve({
          items: [
            {
              recordId,
              occurredAt: new Date('2026-06-04T00:00:00.000Z'),
              pointCount: 1,
              startedAt: trailData.startedAt,
              endedAt: trailData.endedAt,
              createdAt: trailData.createdAt,
              updatedAt: trailData.updatedAt,
            },
          ],
          total: 1,
        }),
      ),
    };
    const records = {
      findById: vi.fn(() => Promise.resolve(currentRecord)),
    };

    testingModule = await Test.createTestingModule({
      providers: [
        { provide: DailyRecordReaderPort, useValue: records },
        { provide: Trails, useValue: trails },
        TrailRecordLink,
        SaveTrail,
        GetTrail,
        DeleteTrail,
        ListTrails,
      ],
    }).compile();
  });

  it('saves a normalized trail for an owned activity record', async () => {
    const result = await testingModule
      .get(SaveTrail)
      .execute(userId, recordId, {
        points: [
          {
            lat: 39.9,
            lng: 116.4,
            timestamp: '2026-06-04T08:00:00.000Z',
          },
        ],
      });

    expect(result.isOk()).toBe(true);
    expect(trails.upsert).toHaveBeenCalledWith(userId, recordId, [
      {
        lat: 39.9,
        lng: 116.4,
        timestamp: '2026-06-04T08:00:00.000Z',
        altitudeM: null,
        speedMps: null,
      },
    ]);
    expect(result._unsafeUnwrap()).toMatchObject({
      recordId,
      pointCount: 1,
      startedAt: '2026-06-04T08:00:00.000Z',
    });
  });

  it('returns RESOURCE_NOT_FOUND for a foreign record', async () => {
    currentRecord = null;

    const result = await testingModule
      .get(SaveTrail)
      .execute(userId, recordId, { points: [] });

    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr().code).toBe('RESOURCE_NOT_FOUND');
    expect(trails.upsert).not.toHaveBeenCalled();
  });

  it('rejects trails on non-activity records and invalid points', async () => {
    currentRecord = recordFact({ kind: 'water' });
    const wrongKind = await testingModule
      .get(SaveTrail)
      .execute(userId, recordId, { points: [] });
    expect(wrongKind.isErr()).toBe(true);
    expect(wrongKind._unsafeUnwrapErr().code).toBe('VALIDATION_FAILED');

    currentRecord = recordFact();
    const badPoints = await testingModule
      .get(SaveTrail)
      .execute(userId, recordId, {
        points: [{ lat: 999, lng: 0, timestamp: '2026-06-04T08:00:00.000Z' }],
      });
    expect(badPoints.isErr()).toBe(true);
    expect(badPoints._unsafeUnwrapErr().code).toBe('VALIDATION_FAILED');
  });

  it('maps a missing trail to RESOURCE_NOT_FOUND on read', async () => {
    trails.findByRecord.mockResolvedValueOnce(null);

    const result = await testingModule.get(GetTrail).execute(userId, recordId);

    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr().code).toBe('RESOURCE_NOT_FOUND');
  });

  it('deletes a trail idempotently after ownership check', async () => {
    const result = await testingModule
      .get(DeleteTrail)
      .execute(userId, recordId);

    expect(result.isOk()).toBe(true);
    expect(trails.deleteByRecord).toHaveBeenCalledWith(userId, recordId);
  });

  it('lists trail summaries for the date range and rejects invalid ranges/limits', async () => {
    const result = await testingModule
      .get(ListTrails)
      .execute(userId, '2026-06-01', '2026-06-30', 10);
    expect(result.isOk()).toBe(true);
    expect(result._unsafeUnwrap().items[0]).toMatchObject({
      recordId,
      occurredAt: '2026-06-04',
      pointCount: 1,
    });
    expect(trails.listByDateRange).toHaveBeenCalledWith({
      userId,
      from: new Date('2026-06-01T00:00:00.000Z'),
      to: new Date('2026-06-30T00:00:00.000Z'),
      limit: 10,
    });

    const reversed = await testingModule
      .get(ListTrails)
      .execute(userId, '2026-06-30', '2026-06-01');
    expect(reversed._unsafeUnwrapErr().code).toBe('VALIDATION_FAILED');

    const tooLarge = await testingModule
      .get(ListTrails)
      .execute(userId, '2026-06-01', '2026-06-30', 51);
    expect(tooLarge._unsafeUnwrapErr().code).toBe('VALIDATION_FAILED');
  });
});
