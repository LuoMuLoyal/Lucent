import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { BaselineService } from './baseline.js';
import { BaselineDimension } from '../../domain/baseline/baseline.js';
import { TriggerType } from '../../domain/suggestion/suggestion.types.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    upsert: vi.fn(),
    updateAndCount: vi.fn(),
    createAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.upsert.mockResolvedValue({});
  collection.updateAndCount.mockResolvedValue(1);
  collection.createAndCount.mockResolvedValue(1);
  return collection;
}

describe('BaselineService', () => {
  let service: BaselineService;
  let baselines: ReturnType<typeof buildCollection>;
  let observations: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    baselines = buildCollection();
    observations = buildCollection();
    prisma = {
      db: {
        transaction: vi.fn(
          (callback: (tx: unknown) => Promise<unknown>): Promise<unknown> =>
            callback({
              orm: {
                public: {
                  UserSuggestionBaseline: baselines,
                  UserSuggestionBaselineObservation: observations,
                },
              },
            }),
        ),
      },
      orm: {
        UserSuggestionBaseline: baselines,
        UserSuggestionBaselineObservation: observations,
      },
    } as unknown as DeepMocked<PrismaService>;
    service = new BaselineService(prisma);
  });

  describe('getBaseline', () => {
    it('returns null when no baseline record exists', async () => {
      const result = await service.getBaseline(
        'user-1',
        BaselineDimension.WATER_INTAKE,
      );

      expect(result).toBeNull();
    });

    it('returns the stored baseline record', async () => {
      const establishedAt = new Date('2026-07-07');
      baselines.first.mockResolvedValue({
        userId: 'user-1',
        dimension: BaselineDimension.WATER_INTAKE,
        daysCollected: 5,
        baselineValue: 6,
        establishedAt,
      });

      const result = await service.getBaseline(
        'user-1',
        BaselineDimension.WATER_INTAKE,
      );

      expect(result).toEqual({
        userId: 'user-1',
        dimension: BaselineDimension.WATER_INTAKE,
        daysCollected: 5,
        baselineValue: 6,
        establishedAt,
      });
    });
  });

  describe('isBaselineReady', () => {
    it('returns true when establishedAt is set', async () => {
      baselines.first.mockResolvedValue({
        daysCollected: 5,
        baselineValue: 6,
        establishedAt: new Date('2026-07-07'),
      });

      await expect(
        service.isBaselineReady('user-1', BaselineDimension.SLEEP_DURATION),
      ).resolves.toBe(true);
    });

    it('returns false when establishedAt is null', async () => {
      baselines.first.mockResolvedValue({
        daysCollected: 1,
        baselineValue: null,
        establishedAt: null,
      });

      await expect(
        service.isBaselineReady('user-1', BaselineDimension.SLEEP_DURATION),
      ).resolves.toBe(false);
    });

    it('returns false when no baseline record exists', async () => {
      await expect(
        service.isBaselineReady('user-1', BaselineDimension.MOOD),
      ).resolves.toBe(false);
    });
  });

  describe('getBaselineStatus', () => {
    it('returns a map with all dimensions set to false when no records exist', async () => {
      const status = await service.getBaselineStatus('user-1');

      for (const dim of Object.values(BaselineDimension)) {
        expect(status.get(dim)).toBe(false);
      }
    });

    it('marks dimensions as ready when establishedAt is set', async () => {
      baselines.all.mockResolvedValue([
        {
          dimension: BaselineDimension.WATER_INTAKE,
          establishedAt: new Date('2026-07-07'),
        },
        { dimension: BaselineDimension.MOOD, establishedAt: null },
      ]);

      const status = await service.getBaselineStatus('user-1');

      expect(status.get(BaselineDimension.WATER_INTAKE)).toBe(true);
      expect(status.get(BaselineDimension.MOOD)).toBe(false);
      expect(status.get(BaselineDimension.SLEEP_DURATION)).toBe(false);
    });
  });

  describe('recordObservation', () => {
    it('does not persist a non-finite value', async () => {
      await service.recordObservation(
        'user-1',
        BaselineDimension.WATER_INTAKE,
        Number.NaN,
        '2026-07-09',
      );

      expect(observations.createAndCount).not.toHaveBeenCalled();
    });

    it.each(['2026-02-30', '2026-13-01', '2026-00-01'])(
      'does not persist an invalid calendar date: %s',
      async (date) => {
        await service.recordObservation(
          'user-1',
          BaselineDimension.WATER_INTAKE,
          1,
          date,
        );

        expect(prisma.db.transaction).not.toHaveBeenCalled();
      },
    );

    it('counts consecutive observations for dimensions without a daily-record kind', async () => {
      observations.all.mockResolvedValue([
        { localDate: '2026-07-09' },
        { localDate: '2026-07-08' },
        { localDate: '2026-07-07' },
      ]);
      await service.recordObservation(
        'user-1',
        BaselineDimension.MEDICATION_ADHERENCE,
        2,
        '2026-07-09',
      );

      expect(baselines.upsert).toHaveBeenCalledWith({
        conflictOn: ['userId', 'dimension'],
        create: {
          userId: 'user-1',
          dimension: BaselineDimension.MEDICATION_ADHERENCE,
          daysCollected: 3,
          baselineValue: 2,
          establishedAt: expect.any(Date),
        },
        update: {},
      });
    });

    it('records an explicit zero and skips missing, non-finite, or insufficient signals', async () => {
      await service.recordObservations('user-1', '2026-07-09', [
        {
          signalId: 'explicit-zero',
          source: 'record',
          kind: 'water_count',
          recordedAt: new Date('2026-07-09T00:00:00.000Z'),
          payload: {
            observedValue: 0,
            coverage: { sufficient: true },
          },
          userId: 'user-1',
          triggerType: TriggerType.TIMER,
        },
        {
          signalId: 'missing-value',
          source: 'record',
          kind: 'water_count',
          recordedAt: new Date('2026-07-09T00:00:00.000Z'),
          payload: { coverage: { sufficient: true } },
          userId: 'user-1',
          triggerType: TriggerType.TIMER,
        },
        {
          signalId: 'non-finite',
          source: 'record',
          kind: 'water_count',
          recordedAt: new Date('2026-07-09T00:00:00.000Z'),
          payload: {
            observedValue: Number.NaN,
            coverage: { sufficient: true },
          },
          userId: 'user-1',
          triggerType: TriggerType.TIMER,
        },
        {
          signalId: 'insufficient',
          source: 'record',
          kind: 'water_count',
          recordedAt: new Date('2026-07-09T00:00:00.000Z'),
          payload: {
            observedValue: 4,
            coverage: { sufficient: false },
          },
          userId: 'user-1',
          triggerType: TriggerType.TIMER,
        },
      ]);

      expect(observations.createAndCount).toHaveBeenCalledTimes(1);
      expect(observations.createAndCount).toHaveBeenCalledWith(
        [
          {
            userId: 'user-1',
            dimension: BaselineDimension.WATER_INTAKE,
            localDate: '2026-07-09',
            value: 0,
          },
        ],
        {
          onConflict: 'skip',
          conflictOn: ['userId', 'dimension', 'localDate'],
        },
      );
    });

    it('stores one observation per user, dimension, and local date before updating the baseline', async () => {
      await service.recordObservation(
        'user-1',
        BaselineDimension.WATER_INTAKE,
        6,
        '2026-07-09',
      );

      expect(observations.createAndCount).toHaveBeenCalledWith(
        [
          {
            userId: 'user-1',
            dimension: BaselineDimension.WATER_INTAKE,
            localDate: '2026-07-09',
            value: 6,
          },
        ],
        {
          onConflict: 'skip',
          conflictOn: ['userId', 'dimension', 'localDate'],
        },
      );
    });

    it('reconciles the aggregate baseline when the date observation already exists', async () => {
      observations.createAndCount.mockResolvedValue(0);
      await service.recordObservation(
        'user-1',
        BaselineDimension.WATER_INTAKE,
        6,
        '2026-07-09',
      );

      expect(baselines.upsert).toHaveBeenCalled();
      expect(baselines.updateAndCount).toHaveBeenCalled();
    });

    it('creates a new baseline record when one observation day is present', async () => {
      observations.all.mockResolvedValue([{ localDate: '2026-07-09' }]);

      await service.recordObservation(
        'user-1',
        BaselineDimension.WATER_INTAKE,
        6,
        '2026-07-09',
      );

      expect(baselines.upsert).toHaveBeenCalledWith({
        conflictOn: ['userId', 'dimension'],
        create: {
          userId: 'user-1',
          dimension: BaselineDimension.WATER_INTAKE,
          daysCollected: 1,
          baselineValue: null,
          establishedAt: null,
        },
        update: {},
      });
    });

    it('creates a new baseline record with establishedAt after three observation days', async () => {
      observations.all.mockResolvedValue([
        { localDate: '2026-07-09' },
        { localDate: '2026-07-08' },
        { localDate: '2026-07-07' },
      ]);

      await service.recordObservation(
        'user-1',
        BaselineDimension.WATER_INTAKE,
        7,
        '2026-07-09',
      );

      expect(baselines.upsert).toHaveBeenCalledWith({
        conflictOn: ['userId', 'dimension'],
        create: {
          userId: 'user-1',
          dimension: BaselineDimension.WATER_INTAKE,
          daysCollected: 3,
          baselineValue: 7,
          establishedAt: expect.any(Date),
        },
        update: {},
      });
    });

    it('updates existing baseline record when it exists', async () => {
      observations.all.mockResolvedValue([{ localDate: '2026-07-09' }]);
      await service.recordObservation(
        'user-1',
        BaselineDimension.WATER_INTAKE,
        6,
        '2026-07-09',
      );

      expect(baselines.updateAndCount).toHaveBeenCalledWith({
        daysCollected: 1,
      });
    });

    it('does not establish with fewer than three observation days', async () => {
      observations.all.mockResolvedValue([{ localDate: '2026-07-09' }]);

      await service.recordObservation(
        'user-1',
        BaselineDimension.MEDICATION_ADHERENCE,
        2,
        '2026-07-09',
      );

      expect(baselines.upsert).toHaveBeenCalledWith({
        conflictOn: ['userId', 'dimension'],
        create: {
          userId: 'user-1',
          dimension: BaselineDimension.MEDICATION_ADHERENCE,
          daysCollected: 1,
          baselineValue: null,
          establishedAt: null,
        },
        update: {},
      });
    });

    it('counts consecutive days backwards from the target date', async () => {
      observations.all.mockResolvedValue([
        { localDate: '2026-07-09' },
        { localDate: '2026-07-08' },
        { localDate: '2026-07-07' },
        { localDate: '2026-07-05' },
      ]);

      await service.recordObservation(
        'user-1',
        BaselineDimension.SLEEP_DURATION,
        400,
        '2026-07-09',
      );

      const createCall = baselines.upsert.mock.calls[0]?.[0] as {
        create: { daysCollected: number };
      };
      expect(createCall.create.daysCollected).toBe(3);
    });

    it('does not establish a baseline before three covered observation days', async () => {
      await service.recordObservation(
        'user-1',
        BaselineDimension.WATER_INTAKE,
        7,
        '2026-07-09',
      );

      expect(baselines.upsert).toHaveBeenCalledWith({
        conflictOn: ['userId', 'dimension'],
        create: {
          userId: 'user-1',
          dimension: BaselineDimension.WATER_INTAKE,
          daysCollected: 0,
          baselineValue: null,
          establishedAt: null,
        },
        update: {},
      });
    });
  });
});
