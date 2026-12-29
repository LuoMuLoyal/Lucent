import { PrismaReportInsightFeedbackStore } from './insight-feedback.js';

describe('PrismaReportInsightFeedbackStore', () => {
  const makePrisma = () => {
    const collection = {
      where: vi.fn(),
      select: vi.fn(),
      all: vi.fn(),
      upsert: vi.fn(),
    };
    collection.where.mockReturnValue(collection);
    collection.select.mockReturnValue(collection);
    return {
      orm: { UserReportInsightFeedback: collection },
      collection,
    };
  };

  it('lists stored feedback for the user', async () => {
    const prisma = makePrisma();
    prisma.collection.all.mockResolvedValue([
      {
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'useful',
        updatedAt: new Date('2026-06-12T08:00:00.000Z'),
      },
    ]);
    const store = new PrismaReportInsightFeedbackStore(prisma as never);

    const rows = await store.listFeedback('u1');

    expect(prisma.collection.where).toHaveBeenCalledWith({ userId: 'u1' });
    expect(prisma.collection.select).toHaveBeenCalledWith(
      'targetType',
      'targetId',
      'feedback',
      'updatedAt',
    );
    expect(rows).toEqual([
      {
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'useful',
        updatedAt: new Date('2026-06-12T08:00:00.000Z'),
      },
    ]);
  });

  it('upserts feedback by user and target', async () => {
    const prisma = makePrisma();
    prisma.collection.upsert.mockResolvedValue({
      targetType: 'pattern',
      targetId: 'hydration_trend',
      feedback: 'not_applicable',
      updatedAt: new Date('2026-06-12T09:00:00.000Z'),
    });
    const store = new PrismaReportInsightFeedbackStore(prisma as never);

    const row = await store.recordFeedback(
      'u1',
      'pattern',
      'hydration_trend',
      'not_applicable',
    );

    expect(prisma.collection.select).toHaveBeenCalledWith(
      'targetType',
      'targetId',
      'feedback',
      'updatedAt',
    );
    expect(prisma.collection.upsert).toHaveBeenCalledWith({
      conflictOn: ['userId', 'targetType', 'targetId'],
      create: {
        userId: 'u1',
        targetType: 'pattern',
        targetId: 'hydration_trend',
        feedback: 'not_applicable',
      },
      update: { feedback: 'not_applicable' },
    });
    expect(row.feedback).toBe('not_applicable');
  });
});
