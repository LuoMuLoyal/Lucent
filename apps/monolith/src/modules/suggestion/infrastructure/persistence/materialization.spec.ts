import { MaterializationStore } from './materialization.js';
import type {
  MaterializationRow,
  MaterializationStatus,
} from '../../application/ports/materialization.js';

type MaterializationDbRow = Omit<MaterializationRow, 'localDate'> & {
  localDate: string;
};

function row(
  overrides: Partial<MaterializationDbRow> = {},
): MaterializationDbRow {
  return {
    id: 'materialization-1',
    userId: 'user-1',
    localDate: '2026-08-09',
    sourceVersion: 1,
    computedVersion: 0,
    status: 'pending',
    reasonCodes: ['daily_record_changed'],
    lastErrorCode: null,
    queuedAt: new Date('2026-08-09T08:00:00.000Z'),
    computedAt: null,
    updatedAt: new Date('2026-08-09T08:00:00.000Z'),
    ...overrides,
  };
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    updateAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.create.mockResolvedValue(row());
  collection.updateFirst.mockResolvedValue(row());
  collection.updateAndCount.mockResolvedValue(1);
  return collection;
}

describe('MaterializationStore', () => {
  let store: MaterializationStore;
  let rows: ReturnType<typeof buildCollection>;
  let metrics: {
    recordSuggestionMaterializationReady: vi.Mock;
    recordSuggestionMaterializationFailed: vi.Mock;
    recordSuggestionStaleAge: vi.Mock;
  };

  beforeEach(() => {
    rows = buildCollection();
    metrics = {
      recordSuggestionMaterializationReady: vi.fn(),
      recordSuggestionMaterializationFailed: vi.fn(),
      recordSuggestionStaleAge: vi.fn(),
    };
    store = new MaterializationStore(
      { orm: { UserSuggestionMaterialization: rows } } as never,
      undefined,
      metrics as never,
    );
  });

  it('returns empty when no materialization exists', async () => {
    await expect(
      store.readStatus('user-1', '2026-08-09'),
    ).resolves.toMatchObject({
      status: 'empty' satisfies MaterializationStatus,
      sourceVersion: 0,
      computedVersion: 0,
    });
  });

  it.each([
    ['pending', row({ status: 'pending', sourceVersion: 2 })],
    ['ready', row({ status: 'ready', sourceVersion: 2, computedVersion: 2 })],
    ['failed', row({ status: 'failed', sourceVersion: 2, computedVersion: 1 })],
    ['stale', row({ status: 'ready', sourceVersion: 3, computedVersion: 2 })],
  ] as const)(
    'maps persisted %s to its public materialization status',
    async (expected, persisted) => {
      rows.first.mockResolvedValue(persisted);

      await expect(
        store.readStatus('user-1', '2026-08-09'),
      ).resolves.toMatchObject({
        status: expected satisfies MaterializationStatus,
        sourceVersion: persisted.sourceVersion,
        computedVersion: persisted.computedVersion,
      });
    },
  );

  it('creates pending state without accepting raw suggestion content', async () => {
    await store.markPending({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 4,
      reasonCodes: ['event_changed'],
    });

    expect(rows.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        sourceVersion: 4,
        status: 'pending',
        reasonCodes: ['event_changed'],
      }),
    );
    expect(rows.create.mock.calls[0]?.[0]).not.toHaveProperty('payload');
  });

  it('does not let an older pending version overwrite a newer source version', async () => {
    rows.first.mockResolvedValue(row({ sourceVersion: 5, status: 'pending' }));

    await store.markPending({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 4,
      reasonCodes: ['daily_record_changed'],
    });

    expect(rows.updateFirst).not.toHaveBeenCalled();
    expect(rows.updateAndCount).not.toHaveBeenCalled();
  });

  it('does not mark a newer pending version ready when an older job completes', async () => {
    rows.first.mockResolvedValue(row({ sourceVersion: 3, status: 'pending' }));
    rows.updateAndCount.mockResolvedValue(0);

    const result = await store.markReady({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 2,
    });

    expect(rows.where).toHaveBeenCalledWith(
      expect.objectContaining({ sourceVersion: 2 }),
    );
    expect(result.status).toBe('pending');
  });

  it('does not mark a ready materialization failed', async () => {
    rows.first.mockResolvedValue(
      row({
        status: 'ready',
        sourceVersion: 3,
        computedVersion: 3,
      }),
    );

    await store.markFailed({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 3,
      errorCode: 'RECOMPUTE_FAILED',
    });

    expect(rows.where).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceVersion: 3,
        status: 'pending',
      }),
    );
  });

  it('advances computedVersion for a baseline observation failure so generated cards remain readable', async () => {
    rows.first.mockResolvedValue(row({ sourceVersion: 4, computedVersion: 0 }));

    await store.markFailed({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 4,
      computedVersion: 4,
      errorCode: 'BASELINE_OBSERVATION_FAILED',
    });

    expect(rows.updateAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        computedVersion: 4,
        status: 'failed',
        lastErrorCode: 'BASELINE_OBSERVATION_FAILED',
      }),
    );
  });

  it('records ready, failed, and stale-age observations', async () => {
    rows.first
      .mockResolvedValueOnce(row({ status: 'pending' }))
      .mockResolvedValueOnce(
        row({
          status: 'ready',
          sourceVersion: 3,
          computedVersion: 2,
          computedAt: new Date(Date.now() - 5_000),
        }),
      );

    await store.markReady({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 1,
    });
    await store.markFailed({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 1,
      errorCode: 'RECOMPUTE_FAILED',
    });
    await store.readStatus('user-1', '2026-08-09');

    expect(metrics.recordSuggestionMaterializationReady).toHaveBeenCalledTimes(
      1,
    );
    expect(metrics.recordSuggestionMaterializationFailed).toHaveBeenCalledTimes(
      1,
    );
    expect(metrics.recordSuggestionStaleAge).toHaveBeenCalledWith(
      expect.any(Number),
    );
  });
});
