import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import type { RiskAssessment } from '../../domain/safety/risk-assessment.js';
import { PrismaRiskAssessmentStore } from './risk-assessments.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    orderBy: vi.fn(),
    all: vi.fn(),
    upsert: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.all.mockResolvedValue([]);
  return collection;
}

const assessment = {
  userId: 'user-1',
  checkType: 'static',
  riskScore: 12,
  riskLevel: 'caution',
  result: {
    overallRiskLevel: 'caution',
    overallRiskScore: 12,
    currentMedicineCount: 1,
    checkedMedicineCount: 1,
    findings: [],
    coverageIssues: [],
    redFlags: [],
  },
} as unknown as RiskAssessment;

describe('PrismaRiskAssessmentStore', () => {
  let store: PrismaRiskAssessmentStore;
  let records: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    records = buildCollection();
    prisma = {
      orm: { MedicineRiskCheckRecord: records },
    } as unknown as DeepMocked<PrismaService>;
    store = new PrismaRiskAssessmentStore(prisma);
  });

  it('upserts on userId and checkType', async () => {
    records.upsert.mockResolvedValue({
      id: 'risk-1',
      userId: 'user-1',
      checkType: 'static',
      result: assessment.result,
      riskScore: 12,
      riskLevel: 'caution',
      isStale: false,
      createdAt: new Date('2026-07-10T08:00:00.000Z'),
      updatedAt: new Date('2026-07-10T08:00:00.000Z'),
    });

    const row = await store.save(assessment);

    expect(records.upsert).toHaveBeenCalledWith({
      conflictOn: ['userId', 'checkType'],
      create: expect.objectContaining({
        userId: 'user-1',
        checkType: 'static',
        isStale: false,
      }),
      update: expect.objectContaining({ isStale: false }),
    });
    expect(row.id).toBe('risk-1');
    expect(row.result.overallRiskLevel).toBe('caution');
  });

  it('lists assessments newest first', async () => {
    await store.findByUser('user-1');
    expect(records.where).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(records.orderBy).toHaveBeenCalledWith(expect.any(Function));
  });
});
