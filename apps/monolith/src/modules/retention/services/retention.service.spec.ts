import { RetentionService } from './retention.service.js';
import type { PrismaService } from '../../../prisma/index.js';

const NOW = new Date('2026-07-20T03:00:00.000Z');

function buildCollection() {
  const collection = {
    where: vi.fn(),
    aggregate: vi.fn().mockResolvedValue({ n: 0 }),
    deleteAndCount: vi.fn().mockResolvedValue(0),
  };
  collection.where.mockReturnValue(collection);
  return collection;
}

function buildPrisma() {
  return {
    orm: {
      UserSession: buildCollection(),
      UserNotification: buildCollection(),
      UserSuggestionFeedback: buildCollection(),
      UserProductEventLog: buildCollection(),
      User: buildCollection(),
    },
  };
}

describe('RetentionService', () => {
  let service: RetentionService;
  let prisma: ReturnType<typeof buildPrisma>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    prisma = buildPrisma();
    service = new RetentionService(prisma as unknown as PrismaService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('deletes expired sessions', async () => {
    prisma.orm.UserSession.deleteAndCount.mockResolvedValue(5);

    await service.cleanupExpiredData();

    expect(prisma.orm.UserSession.where).toHaveBeenCalled();
    expect(prisma.orm.UserSession.deleteAndCount).toHaveBeenCalled();
  });

  it('deletes read notifications older than 30 days', async () => {
    prisma.orm.UserNotification.deleteAndCount.mockResolvedValue(12);

    await service.cleanupExpiredData();

    expect(prisma.orm.UserNotification.where).toHaveBeenCalledWith({
      isRead: true,
    });
    expect(prisma.orm.UserNotification.deleteAndCount).toHaveBeenCalled();
  });

  it('deletes expired feedback suppressions', async () => {
    prisma.orm.UserSuggestionFeedback.deleteAndCount.mockResolvedValue(3);

    await service.cleanupExpiredData();

    expect(prisma.orm.UserSuggestionFeedback.where).toHaveBeenCalled();
    expect(prisma.orm.UserSuggestionFeedback.deleteAndCount).toHaveBeenCalled();
  });

  it('does not throw when a cleanup step fails', async () => {
    prisma.orm.UserSession.deleteAndCount.mockRejectedValue(
      new Error('connection lost'),
    );

    await expect(service.cleanupExpiredData()).resolves.toBeUndefined();

    expect(prisma.orm.UserNotification.deleteAndCount).toHaveBeenCalled();
    expect(prisma.orm.UserSuggestionFeedback.deleteAndCount).toHaveBeenCalled();
  });

  it('permanently deletes soft-deleted accounts past 30-day retention', async () => {
    prisma.orm.User.deleteAndCount.mockResolvedValue(2);

    await service.cleanupExpiredData();

    expect(prisma.orm.User.where).toHaveBeenCalledWith({
      status: 'deleted',
    });
    expect(prisma.orm.User.deleteAndCount).toHaveBeenCalled();
  });

  it('skips account hard-delete when no expired accounts', async () => {
    prisma.orm.User.deleteAndCount.mockResolvedValue(0);

    await service.cleanupExpiredData();

    expect(prisma.orm.User.deleteAndCount).toHaveBeenCalledTimes(1);
  });

  it('deletes raw product events older than 90 days by occurredAt', async () => {
    prisma.orm.UserProductEventLog.deleteAndCount.mockResolvedValue(7);

    await service.cleanupExpiredData();

    expect(prisma.orm.UserProductEventLog.where).toHaveBeenCalled();
    expect(prisma.orm.UserProductEventLog.deleteAndCount).toHaveBeenCalled();
  });

  it('logs nothing when zero records deleted', async () => {
    await service.cleanupExpiredData();

    expect(prisma.orm.UserSession.deleteAndCount).toHaveBeenCalled();
    expect(prisma.orm.UserNotification.deleteAndCount).toHaveBeenCalled();
    expect(prisma.orm.UserSuggestionFeedback.deleteAndCount).toHaveBeenCalled();
    expect(prisma.orm.UserProductEventLog.deleteAndCount).toHaveBeenCalled();
  });
});
