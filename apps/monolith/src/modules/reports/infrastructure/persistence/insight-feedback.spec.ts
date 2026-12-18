import { PrismaReportInsightFeedbackStore } from './insight-feedback.js';

describe('PrismaReportInsightFeedbackStore', () => {
  const makePrisma = () => ({
    userReportInsightFeedback: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
  });

  it('lists stored feedback for the user', async () => {
    const prisma = makePrisma();
    prisma.userReportInsightFeedback.findMany.mockResolvedValue([
      {
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'useful',
        updatedAt: new Date('2026-06-12T08:00:00.000Z'),
      },
    ]);
    const store = new PrismaReportInsightFeedbackStore(prisma as never);

    const rows = await store.listFeedback('u1');

    expect(prisma.userReportInsightFeedback.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      select: {
        targetType: true,
        targetId: true,
        feedback: true,
        updatedAt: true,
      },
    });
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
    prisma.userReportInsightFeedback.upsert.mockResolvedValue({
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

    expect(prisma.userReportInsightFeedback.upsert).toHaveBeenCalledWith({
      where: {
        userId_targetType_targetId: {
          userId: 'u1',
          targetType: 'pattern',
          targetId: 'hydration_trend',
        },
      },
      create: {
        userId: 'u1',
        targetType: 'pattern',
        targetId: 'hydration_trend',
        feedback: 'not_applicable',
      },
      update: { feedback: 'not_applicable' },
      select: {
        targetType: true,
        targetId: true,
        feedback: true,
        updatedAt: true,
      },
    });
    expect(row.feedback).toBe('not_applicable');
  });
});
