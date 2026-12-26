import { SuggestionRecomputeWorkerService } from './worker.service.js';
import type { RecomputeJobData } from './queue.service.js';

function job(overrides: Partial<RecomputeJobData> = {}): RecomputeJobData {
  return {
    userId: 'user-1',
    localDate: '2026-08-09',
    sourceVersion: 1,
    reasonCodes: ['daily_record_changed'],
    ...overrides,
  };
}

function status(overrides: Record<string, unknown> = {}) {
  return {
    id: 'mat-1',
    userId: 'user-1',
    localDate: new Date('2026-08-09T00:00:00.000Z'),
    sourceVersion: 1,
    computedVersion: 0,
    status: 'pending' as const,
    reasonCodes: ['daily_record_changed' as const],
    lastErrorCode: null,
    queuedAt: new Date('2026-08-09T08:00:00.000Z'),
    computedAt: null,
    updatedAt: new Date('2026-08-09T08:00:00.000Z'),
    ...overrides,
  };
}

/**
 * User-locale lookup the worker performs before generating copy. Defaults to a
 * user with no stored preference, which resolves to the product default —
 * pass a locale to assert the profile-driven path.
 */
function prismaDouble(locale: string | null = null) {
  const users = {
    where: vi.fn(),
    select: vi.fn(),
    include: vi.fn(),
    first: vi.fn().mockResolvedValue({ id: 'user-1', profile: { locale } }),
  };
  users.where.mockReturnValue(users);
  users.select.mockReturnValue(users);
  users.include.mockReturnValue(users);
  return { orm: { User: users } };
}

const prisma = prismaDouble();

describe('SuggestionRecomputeWorkerService', () => {
  it('recomputes the suggestion materialization and marks the same version ready', async () => {
    const observedSignals = [
      {
        signalId: 'rec_water_2026-08-09',
        source: 'record',
        kind: 'water_count',
        recordedAt: new Date('2026-08-09T00:00:00.000Z'),
        payload: {
          observedValue: 3,
          coverage: { sufficient: true },
        },
        userId: 'user-1',
        triggerType: 'timer',
      },
    ];
    const suggestionService = {
      recompute: vi.fn().mockImplementation(async (...args: unknown[]) => {
        const options = args[3] as {
          onSuccessfulRecompute: (
            signals: typeof observedSignals,
          ) => Promise<void>;
        };
        await options.onSuccessfulRecompute(observedSignals);
        return {
          generatedAt: '2026-08-09T08:00:01.000Z',
          primary: undefined,
          secondary: undefined,
          observations: undefined,
        };
      }),
    };
    const materializationStore = {
      readStatus: vi.fn().mockResolvedValue(status()),
      markReady: vi.fn().mockResolvedValue(
        status({
          computedVersion: 1,
          status: 'ready',
          computedAt: new Date('2026-08-09T08:00:02.000Z'),
        }),
      ),
      markFailed: vi.fn(),
    };
    const cache = {
      invalidateSignals: vi.fn().mockResolvedValue(undefined),
      invalidateBaseline: vi.fn().mockResolvedValue(undefined),
    };
    const baseline = {
      recordObservations: vi.fn().mockResolvedValue(undefined),
    };
    const metrics = {
      recordSuggestionRecomputeDuration: vi.fn(),
    };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prisma as never,
      metrics as never,
    );

    await worker.process(job());

    expect(suggestionService.recompute).toHaveBeenCalledWith(
      'user-1',
      '2026-08-09',
      undefined,
      expect.objectContaining({ locale: 'zh-CN', sourceVersion: 1 }),
    );
    expect(baseline.recordObservations).toHaveBeenCalledWith(
      'user-1',
      '2026-08-09',
      observedSignals,
    );
    expect(cache.invalidateBaseline).toHaveBeenCalledWith('user-1');
    expect(cache.invalidateSignals).toHaveBeenCalledWith(
      'user-1',
      '2026-08-09',
    );
    expect(materializationStore.markReady).toHaveBeenCalledWith({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 1,
      reasonCodes: ['daily_record_changed'],
    });
    expect(metrics.recordSuggestionRecomputeDuration).toHaveBeenCalledWith(
      'success',
      expect.any(Number),
    );
  });

  it('skips a job whose source version is already ready', async () => {
    const suggestionService = { recompute: vi.fn() };
    const materializationStore = {
      readStatus: vi.fn().mockResolvedValue(
        status({
          sourceVersion: 3,
          computedVersion: 3,
          status: 'ready',
        }),
      ),
      markReady: vi.fn(),
      markFailed: vi.fn(),
    };
    const cache = { invalidateSignals: vi.fn() };
    const baseline = { recordObservations: vi.fn() };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prisma as never,
    );

    await worker.process(job({ sourceVersion: 3 }));

    expect(suggestionService.recompute).not.toHaveBeenCalled();
    expect(cache.invalidateSignals).not.toHaveBeenCalled();
    expect(materializationStore.markReady).not.toHaveBeenCalled();
  });

  it('marks the exact version failed and rethrows worker errors', async () => {
    const error = new Error('rule failed');
    const suggestionService = {
      recompute: vi.fn().mockRejectedValue(error),
    };
    const materializationStore = {
      readStatus: vi.fn().mockResolvedValue(status()),
      markReady: vi.fn(),
      markFailed: vi.fn().mockResolvedValue(status({ status: 'failed' })),
    };
    const cache = {
      invalidateSignals: vi.fn().mockResolvedValue(undefined),
      invalidateBaseline: vi.fn().mockResolvedValue(undefined),
    };
    const baseline = { recordObservations: vi.fn() };
    const metrics = {
      recordSuggestionRecomputeDuration: vi.fn(),
    };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prisma as never,
      metrics as never,
    );

    await expect(worker.process(job())).rejects.toThrow('rule failed');

    expect(materializationStore.markFailed).toHaveBeenCalledWith({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 1,
      errorCode: 'RECOMPUTE_FAILED',
    });
    expect(metrics.recordSuggestionRecomputeDuration).toHaveBeenCalledWith(
      'failed',
      expect.any(Number),
    );
  });

  it('preserves the worker error and attempts failed state when status reads fail during recovery', async () => {
    const error = new Error('rule failed');
    const suggestionService = {
      recompute: vi.fn().mockRejectedValue(error),
    };
    const materializationStore = {
      readStatus: vi
        .fn()
        .mockResolvedValueOnce(status())
        .mockRejectedValueOnce(new Error('materialization read failed')),
      markReady: vi.fn(),
      markFailed: vi.fn().mockResolvedValue(status({ status: 'failed' })),
    };
    const cache = {
      invalidateSignals: vi.fn().mockResolvedValue(undefined),
      invalidateBaseline: vi.fn().mockResolvedValue(undefined),
    };
    const baseline = { recordObservations: vi.fn() };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prisma as never,
    );

    await expect(worker.process(job())).rejects.toThrow('rule failed');

    expect(materializationStore.markFailed).toHaveBeenCalledWith({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 1,
      errorCode: 'RECOMPUTE_FAILED',
    });
  });

  it('continues with a newer pending version when an active job was updated', async () => {
    const suggestionService = {
      recompute: vi.fn().mockResolvedValue({ generatedAt: 'old' }),
    };
    const materializationStore = {
      readStatus: vi
        .fn()
        .mockResolvedValueOnce(status())
        .mockResolvedValueOnce(status({ sourceVersion: 2 }))
        .mockResolvedValueOnce(status({ sourceVersion: 2 }))
        .mockResolvedValueOnce(status({ sourceVersion: 2 }))
        .mockResolvedValueOnce(
          status({ sourceVersion: 2, status: 'ready', computedVersion: 2 }),
        ),
      markReady: vi.fn().mockResolvedValue(undefined),
      markFailed: vi.fn(),
    };
    const cache = { invalidateSignals: vi.fn().mockResolvedValue(undefined) };
    const baseline = { recordObservations: vi.fn() };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prisma as never,
    );

    await worker.process(job());

    expect(suggestionService.recompute).toHaveBeenCalledTimes(2);
    expect(materializationStore.markReady).toHaveBeenCalledWith({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 2,
      reasonCodes: ['daily_record_changed'],
    });
  });

  it('continues with a newer pending version when the older recompute fails', async () => {
    const suggestionService = {
      recompute: vi
        .fn()
        .mockRejectedValueOnce(new Error('old version failed'))
        .mockResolvedValueOnce({ generatedAt: 'new' }),
    };
    const materializationStore = {
      readStatus: vi
        .fn()
        .mockResolvedValueOnce(status())
        .mockResolvedValueOnce(status({ sourceVersion: 2 }))
        .mockResolvedValueOnce(status({ sourceVersion: 2 }))
        .mockResolvedValueOnce(
          status({ sourceVersion: 2, status: 'ready', computedVersion: 2 }),
        )
        .mockResolvedValueOnce(
          status({ sourceVersion: 2, status: 'ready', computedVersion: 2 }),
        ),
      markReady: vi.fn().mockResolvedValue(undefined),
      markFailed: vi.fn(),
    };
    const cache = { invalidateSignals: vi.fn().mockResolvedValue(undefined) };
    const baseline = { recordObservations: vi.fn() };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prisma as never,
    );

    await worker.process(job());

    expect(suggestionService.recompute).toHaveBeenCalledTimes(2);
    expect(materializationStore.markFailed).not.toHaveBeenCalled();
    expect(materializationStore.markReady).toHaveBeenCalledWith({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 2,
      reasonCodes: ['daily_record_changed'],
    });
  });

  it('keeps generated suggestions and records a fixed materialization error when baseline observation fails', async () => {
    const baselineError = new Error('baseline storage unavailable');
    const observedSignals = [
      {
        signalId: 'rec_water_2026-08-09',
        source: 'record',
        kind: 'water_count',
        recordedAt: new Date('2026-08-09T00:00:00.000Z'),
        payload: { observedValue: 3, coverage: { sufficient: true } },
        userId: 'user-1',
        triggerType: 'timer',
      },
    ];
    const suggestionService = {
      recompute: vi.fn().mockImplementation(async (...args: unknown[]) => {
        const options = args[3] as {
          onSuccessfulRecompute: (
            signals: typeof observedSignals,
          ) => Promise<void>;
        };
        await options.onSuccessfulRecompute(observedSignals);
        return { generatedAt: 'generated', primary: undefined };
      }),
    };
    const materializationStore = {
      readStatus: vi.fn().mockResolvedValue(status()),
      markReady: vi.fn(),
      markFailed: vi.fn().mockResolvedValue(status({ status: 'failed' })),
    };
    const cache = {
      invalidateSignals: vi.fn().mockResolvedValue(undefined),
      invalidateBaseline: vi.fn().mockResolvedValue(undefined),
    };
    const baseline = {
      recordObservations: vi.fn().mockRejectedValue(baselineError),
    };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prisma as never,
    );

    await expect(worker.process(job())).resolves.toBeUndefined();

    expect(materializationStore.markReady).not.toHaveBeenCalled();
    expect(materializationStore.markFailed).toHaveBeenCalledWith({
      userId: 'user-1',
      localDate: '2026-08-09',
      sourceVersion: 1,
      errorCode: 'BASELINE_OBSERVATION_FAILED',
      computedVersion: 1,
    });
    expect(cache.invalidateBaseline).not.toHaveBeenCalled();
  });

  // ── locale resolution ────────────────────────────────────────────────

  /**
   * Builds a worker whose user-locale lookup returns [locale], and returns the
   * `recompute` spy so the caller can assert the locale it was called with.
   */
  async function recomputeLocaleFor(locale: string | null) {
    const suggestionService = {
      recompute: vi.fn().mockResolvedValue({
        generatedAt: '2026-08-09T08:00:01.000Z',
        primary: undefined,
        secondary: undefined,
        observations: undefined,
      }),
    };
    const materializationStore = {
      readStatus: vi.fn().mockResolvedValue(status()),
      markReady: vi.fn().mockResolvedValue(undefined),
      markFailed: vi.fn(),
    };
    const cache = {
      invalidateSignals: vi.fn().mockResolvedValue(undefined),
      invalidateBaseline: vi.fn().mockResolvedValue(undefined),
    };
    const baseline = {
      recordObservations: vi.fn().mockResolvedValue(undefined),
    };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      cache as never,
      baseline as never,
      prismaDouble(locale) as never,
    );

    await worker.process(job());

    return suggestionService.recompute.mock.calls[0]![3] as {
      locale: string;
    };
  }

  it('generates copy in the language stored on the user profile', async () => {
    // Copy is persisted at recompute time, so a hardcoded locale here is what
    // made an English-locale user receive Chinese card titles and bodies.
    const options = await recomputeLocaleFor('en-US');

    expect(options.locale).toBe('en');
  });

  it('keeps the product default when the user has no stored preference', async () => {
    // The client uploads `''` for "follow the system language", so a blank or
    // missing preference is normal and must not become `en`.
    expect((await recomputeLocaleFor(null)).locale).toBe('zh-CN');
    expect((await recomputeLocaleFor('')).locale).toBe('zh-CN');
  });

  it('still recomputes when the locale lookup fails', async () => {
    const suggestionService = {
      recompute: vi.fn().mockResolvedValue({
        generatedAt: '2026-08-09T08:00:01.000Z',
        primary: undefined,
        secondary: undefined,
        observations: undefined,
      }),
    };
    const materializationStore = {
      readStatus: vi.fn().mockResolvedValue(status()),
      markReady: vi.fn().mockResolvedValue(undefined),
      markFailed: vi.fn(),
    };
    const failingUsers = {
      where: vi.fn(),
      select: vi.fn(),
      include: vi.fn(),
      first: vi.fn().mockRejectedValue(new Error('db down')),
    };
    failingUsers.where.mockReturnValue(failingUsers);
    failingUsers.select.mockReturnValue(failingUsers);
    failingUsers.include.mockReturnValue(failingUsers);
    const failingPrisma = { orm: { User: failingUsers } };
    const worker = new SuggestionRecomputeWorkerService(
      suggestionService as never,
      materializationStore as never,
      { invalidateSignals: vi.fn().mockResolvedValue(undefined) } as never,
      { recordObservations: vi.fn().mockResolvedValue(undefined) } as never,
      failingPrisma as never,
    );

    await worker.process(job());

    // A locale lookup is not allowed to fail the recompute.
    expect(suggestionService.recompute).toHaveBeenCalledWith(
      'user-1',
      '2026-08-09',
      undefined,
      expect.objectContaining({ locale: 'zh-CN' }),
    );
  });
});
