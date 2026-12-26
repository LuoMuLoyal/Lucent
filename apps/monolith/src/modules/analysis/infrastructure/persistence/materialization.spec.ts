import { AnalysisMaterializationStore } from './materialization.js';

interface MaterializationMockRow {
  id: string;
  userId: string;
  localDate: string;
  sourceVersion: number;
  computedVersion: number;
  status: string;
  reasonCodes: string[];
  generationCount: number;
  activeVersion: number | null;
  activeAt: Date | null;
  lastManualAt: Date | null;
  lastTriggerKey: string | null;
  lastErrorCode: string | null;
  queuedAt: Date | null;
  computedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function materializationRow(
  overrides: Partial<MaterializationMockRow> = {},
): MaterializationMockRow {
  return {
    id: 'analysis-mat-1',
    userId: 'user-1',
    localDate: '2026-08-10',
    sourceVersion: 1,
    computedVersion: 0,
    status: 'pending',
    reasonCodes: ['symptom_check_in'],
    generationCount: 0,
    activeVersion: null,
    activeAt: null,
    lastManualAt: null,
    lastTriggerKey: null,
    lastErrorCode: null,
    queuedAt: null,
    computedAt: null,
    createdAt: new Date('2026-08-10T08:00:00.000Z'),
    updatedAt: new Date('2026-08-10T08:00:00.000Z'),
    ...overrides,
  };
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    with: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    updateAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.with.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.create.mockResolvedValue(materializationRow());
  collection.updateFirst.mockImplementation(
    (data: Partial<MaterializationMockRow>) =>
      Promise.resolve(materializationRow(data)),
  );
  collection.updateAndCount.mockResolvedValue(1);
  return collection;
}

describe('AnalysisMaterializationStore', () => {
  let store: AnalysisMaterializationStore;
  let rows: ReturnType<typeof buildCollection>;
  let prisma: {
    db: {
      transaction: ReturnType<
        typeof vi.fn<
          (callback: (tx: unknown) => Promise<unknown>) => Promise<unknown>
        >
      >;
    };
    orm: { UserAnalysisMaterialization: ReturnType<typeof buildCollection> };
  };

  beforeEach(() => {
    rows = buildCollection();
    prisma = {
      db: {
        transaction: vi.fn(
          (callback: (tx: unknown) => Promise<unknown>): Promise<unknown> =>
            callback({
              orm: { public: { UserAnalysisMaterialization: rows } },
            }),
        ),
      },
      orm: { UserAnalysisMaterialization: rows },
    };
    store = new AnalysisMaterializationStore(prisma as never);
  });

  it('returns empty status when no materialization exists', async () => {
    await expect(
      store.readStatus('user-1', '2026-08-10'),
    ).resolves.toMatchObject({
      status: 'empty',
      sourceVersion: 0,
      computedVersion: 0,
    });
  });

  it('does not queue once the daily generation cap is reached', async () => {
    rows.first.mockResolvedValue(
      materializationRow({
        sourceVersion: 3,
        computedVersion: 2,
        status: 'pending',
        generationCount: 3,
        activeVersion: null,
        reasonCodes: [],
      }),
    );

    const result = await store.markPending({
      userId: 'user-1',
      localDate: '2026-08-10',
      reasonCode: 'dose_log_changed',
      triggerKey: 'dose:dose-1',
    });

    expect(result.shouldQueue).toBe(false);
    expect(result.status).toBe('stale');
  });

  it('merges pending triggers without an active claim into one source version', async () => {
    const row = materializationRow({
      sourceVersion: 4,
      computedVersion: 3,
      status: 'pending',
      reasonCodes: ['dose_log_changed'],
      generationCount: 0,
      activeVersion: null,
      lastTriggerKey: 'dose:dose-1',
      queuedAt: new Date('2026-08-10T08:00:00.000Z'),
    });
    rows.first.mockResolvedValue(row);
    rows.updateFirst.mockImplementation(
      (data: Partial<MaterializationMockRow>) => {
        Object.assign(row, data);
        return Promise.resolve(row);
      },
    );

    const first = await store.markPending({
      userId: 'user-1',
      localDate: '2026-08-10',
      reasonCode: 'event_changed',
      triggerKey: 'health:event-1',
    });
    const second = await store.markPending({
      userId: 'user-1',
      localDate: '2026-08-10',
      reasonCode: 'dose_log_changed',
      triggerKey: 'dose:dose-2',
    });

    expect(first.sourceVersion).toBe(4);
    expect(second.sourceVersion).toBe(4);
    expect(first.shouldQueue).toBe(false);
    expect(second.shouldQueue).toBe(false);
    expect(row.reasonCodes).toEqual(['dose_log_changed', 'event_changed']);
    expect(prisma.db.transaction).toHaveBeenCalledTimes(2);
  });

  it('advances the source version when a pending active claim receives a trigger', async () => {
    const row = materializationRow({
      sourceVersion: 4,
      computedVersion: 3,
      status: 'pending',
      reasonCodes: ['dose_log_changed'],
      generationCount: 1,
      activeVersion: 4,
      activeAt: new Date('2026-08-10T08:00:00.000Z'),
      lastTriggerKey: 'dose:dose-1',
      queuedAt: new Date('2026-08-10T08:00:00.000Z'),
    });
    rows.first.mockResolvedValue(row);
    rows.updateFirst.mockImplementation(
      (data: Partial<MaterializationMockRow>) => {
        Object.assign(row, data);
        return Promise.resolve(row);
      },
    );

    const result = await store.markPending({
      userId: 'user-1',
      localDate: '2026-08-10',
      reasonCode: 'event_changed',
      triggerKey: 'health:event-1',
    });

    expect(result.sourceVersion).toBe(5);
    expect(result.shouldQueue).toBe(true);
    expect(row.activeVersion).toBeNull();
    expect(row.activeAt).toBeNull();
  });

  it('reclaims an expired active claim before claiming without incrementing during reclaim', async () => {
    const expiredAt = new Date(Date.now() - 16 * 60 * 1000);
    rows.first.mockResolvedValue(
      materializationRow({
        sourceVersion: 4,
        computedVersion: 3,
        status: 'pending',
        reasonCodes: [],
        generationCount: 1,
        activeVersion: 4,
        activeAt: expiredAt,
      }),
    );
    rows.updateAndCount.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    await expect(
      store.claimGeneration('user-1', '2026-08-10', 4),
    ).resolves.toEqual({
      claimed: true,
      status: 'claimed',
      activeVersion: 5,
    });

    expect(rows.updateAndCount.mock.calls[0]?.[0]).toEqual({
      activeVersion: null,
      activeAt: null,
    });
    expect(typeof rows.updateAndCount.mock.calls[1]?.[0]).toBe('function');
  });

  it('rotates the fence so stale worker completions cannot commit after reclaim', async () => {
    const expiredAt = new Date(Date.now() - 16 * 60 * 1000);
    const row = materializationRow({
      sourceVersion: 4,
      computedVersion: 3,
      status: 'pending',
      reasonCodes: [],
      generationCount: 1,
      activeVersion: 4 as number | null,
      activeAt: expiredAt as Date | null,
    });
    rows.first.mockImplementation(() => Promise.resolve({ ...row }));
    let lastWhere: Partial<MaterializationMockRow> = {};
    rows.where.mockImplementation((filter: Partial<MaterializationMockRow>) => {
      lastWhere = filter;
      return rows;
    });
    rows.updateAndCount.mockImplementation(
      (
        data: Partial<MaterializationMockRow> | ((...args: never[]) => unknown),
      ) => {
        if (typeof data === 'function') {
          row.activeVersion = 5;
          row.activeAt = new Date();
          row.generationCount += 1;
          return Promise.resolve(1);
        }
        if (data.activeVersion === null && data.status == null) {
          row.activeVersion = null;
          row.activeAt = null;
          return Promise.resolve(1);
        }
        if (data.status === 'ready' || data.status === 'failed') {
          return Promise.resolve(
            lastWhere.activeVersion === row.activeVersion ? 1 : 0,
          );
        }
        return Promise.resolve(1);
      },
    );

    const claim = await store.claimGeneration('user-1', '2026-08-10', 4);

    expect(claim).toEqual({
      claimed: true,
      status: 'claimed',
      activeVersion: 5,
    });
    await expect(
      store.markReady({
        userId: 'user-1',
        localDate: '2026-08-10',
        sourceVersion: 4,
        activeVersion: 4,
      }),
    ).resolves.toBe(false);
    await expect(
      store.markFailed({
        userId: 'user-1',
        localDate: '2026-08-10',
        sourceVersion: 4,
        activeVersion: 4,
        errorCode: 'STALE_WORKER',
      }),
    ).resolves.toBe(false);
    await expect(
      store.markReady({
        userId: 'user-1',
        localDate: '2026-08-10',
        sourceVersion: 4,
        activeVersion: 5,
      }),
    ).resolves.toBe(true);
  });

  it('does not let an expired claim bypass the daily generation cap', async () => {
    rows.first.mockResolvedValue(
      materializationRow({
        sourceVersion: 4,
        computedVersion: 3,
        status: 'pending',
        reasonCodes: [],
        generationCount: 3,
        activeVersion: 4,
        activeAt: new Date(Date.now() - 16 * 60 * 1000),
      }),
    );

    await expect(
      store.claimGeneration('user-1', '2026-08-10', 4),
    ).resolves.toEqual({ claimed: false, status: 'capped' });

    expect(rows.updateAndCount).toHaveBeenCalledWith({ status: 'capped' });
    expect(rows.updateAndCount).toHaveBeenCalledTimes(1);
  });

  it('fences commit to the exact source version and active claim', async () => {
    const result = await store.markReady({
      userId: 'user-1',
      localDate: '2026-08-10',
      sourceVersion: 4,
      activeVersion: 4,
    });

    expect(rows.where).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceVersion: 4,
        activeVersion: 4,
      }),
    );
    expect(result).toBe(true);
  });

  it('releases a claim using the explicit active generation fence', async () => {
    await store.releaseClaim('user-1', '2026-08-10', 4, 5);

    expect(rows.where).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceVersion: 4,
        activeVersion: 5,
      }),
    );
  });
});
