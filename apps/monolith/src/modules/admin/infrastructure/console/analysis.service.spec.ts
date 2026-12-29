import { okAsync } from '../../../../common/result/index.js';
import type { PrismaService } from '../../../../prisma/index.js';
import type { AuditLogService } from '../../../audit-log/index.js';
import type { AnalysisService } from '../../../analysis/application/use_cases/generate-analysis.js';
import type { AnalysisQueueService } from '../../../analysis/adapters/queue/analysis.js';
import type { AnalysisMaterialization } from '../../../analysis/application/ports/materialization.js';
import { AdminAnalysisService } from './analysis.service.js';

function buildUsers() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    include: vi.fn(),
    first: vi.fn().mockResolvedValue({ id: 'u1', profile: null }),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  return collection;
}

describe('AdminAnalysisService', () => {
  function buildService(options: { configured?: boolean; store?: boolean } = {}) {
    const user = buildUsers();
    const prisma = { orm: { User: user } } as unknown as PrismaService;
    const analysis = {
      resolveDate: vi.fn().mockResolvedValue('2026-12-15'),
      generate: vi.fn().mockResolvedValue({ date: '2026-12-15', summary: 'ok' }),
      readCurrent: vi.fn().mockResolvedValue({ status: 'ready', analysis: null }),
      generateForVersion: vi.fn().mockResolvedValue({ date: '2026-12-15' }),
    };
    const queue = {
      isConfigured: options.configured ?? false,
      enqueue: vi.fn().mockResolvedValue('job-1'),
    };
    const audit = { log: vi.fn().mockReturnValue(okAsync(undefined)) };
    const store = options.store === false
      ? undefined
      : {
          readStatus: vi.fn().mockResolvedValue({
            sourceVersion: 3,
            computedVersion: 2,
            status: 'stale',
            lastTriggerKey: 'key',
          }),
          isRefreshCoolingDown: vi.fn().mockReturnValue(false),
          markPending: vi.fn().mockResolvedValue({
            sourceVersion: 4,
            lastTriggerKey: 'manual-refresh:4',
            shouldQueue: true,
          }),
        };
    const service = new AdminAnalysisService(
      prisma,
      analysis as unknown as AnalysisService,
      queue as unknown as AnalysisQueueService,
      audit as unknown as AuditLogService,
      store as unknown as AnalysisMaterialization | undefined,
    );
    return { service, user, analysis, queue, audit, store };
  }

  it('returns null for a missing or soft-deleted user without calling the engine', async () => {
    const { service, user } = buildService();
    user.first.mockResolvedValue(null);
    await expect(service.refresh('actor', 'u1', {})).resolves.toBeNull();
    await expect(service.refresh('actor', 'u1', {})).resolves.toBeNull();
    expect(user.where).toHaveBeenCalledWith({ id: 'u1', deletedAt: null });
  });

  it('enqueues with the pending sourceVersion when the queue is configured', async () => {
    const { service, queue, audit } = buildService({ configured: true });
    const result = await service.refresh('actor', 'u1', {});
    expect(queue.enqueue).toHaveBeenCalledWith(
      'u1',
      { date: '2026-12-15' },
      'en',
      4,
      'manual_refresh',
      'manual-refresh:4',
    );
    expect(result).toEqual({ status: 'pending', jobId: 'job-1' });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin.analysis.refresh', resourceId: 'u1' }),
    );
  });

  it('returns the current state when the manual refresh is cooling down', async () => {
    const { service, analysis, store } = buildService();
    if (store === undefined) throw new Error('test store missing');
    store.isRefreshCoolingDown.mockReturnValue(true);
    const result = await service.refresh('actor', 'u1', {});
    expect(result).toEqual({ status: 'ready', analysis: null });
    expect(store.markPending).not.toHaveBeenCalled();
    expect(analysis.generateForVersion).not.toHaveBeenCalled();
  });

  it('falls back to synchronous generation without a materialization store', async () => {
    const { service, analysis } = buildService({ store: false });
    await service.refresh('actor', 'u1', { date: '2026-12-14' });
    expect(analysis.generate).toHaveBeenCalledWith(
      'u1',
      { date: '2026-12-14' },
      'en',
    );
  });
});
